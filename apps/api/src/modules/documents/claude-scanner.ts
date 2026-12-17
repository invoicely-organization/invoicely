import Anthropic from '@anthropic-ai/sdk';
import { jobLog } from '../../common/jobs/index.js';
import { type ExpenseScanner, type ScanInput, type ScanResult, ScanRefusedError } from './expense-scanner.js';
import { SCAN_PROMPT, SCAN_PROMPT_VERSION } from './scan-prompt.js';
import { SCAN_OUTPUT_SCHEMA, scanResultOf, wireScanSchema } from './scan-wire.js';

// The answer is bounded: a file of twenty pages with a document on each is about 15 000 tokens of JSON, and the model
// thinks before it answers. An answer cut at the limit is not used.
const MAX_TOKENS = 32_000;
// One request waits at most this long and is sent again once by the SDK (a 429, a 5xx, a broken connection); the
// queue tries the whole scan again after that. Together they stay under the 300 s a job of the queue may run.
const TIMEOUT_MS = 120_000;
const MAX_RETRIES = 1;

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'] as const;
type ImageType = (typeof IMAGE_TYPES)[number];

export interface ClaudeScannerOptions {
  readonly apiKey: string;
  readonly model: string;
  // Another address of the Messages API: a test and the command for the accuracy give a fake one.
  readonly baseURL?: string | undefined;
}

/** The request of one scan: the fixed part first (cached), then the own company and the pages. */
export function scanRequestOf(model: string, input: ScanInput): Anthropic.MessageStreamParams {
  const { company } = input;
  const content: Anthropic.ContentBlockParam[] = [
    {
      type: 'text',
      text: [
        'Фирмата, която е качила файла (получателят):',
        `Наименование: ${company.name}`,
        `ЕИК: ${company.eik ?? 'няма'}`,
        `ДДС номер: ${company.vatNumber ?? 'няма'}`,
        '',
        input.pageCount > input.pages.length
          ? `Файлът има ${input.pageCount} страници. Получаваш първите ${input.pages.length}.`
          : `Файлът има ${input.pages.length === 1 ? '1 страница' : `${input.pages.length} страници`}.`,
      ].join('\n'),
    },
  ];
  for (const page of input.pages) {
    const mediaType = IMAGE_TYPES.find((type) => type === page.mime);
    if (mediaType === undefined) throw new Error(`The page ${page.pageNumber} is not an image the model reads: ${page.mime}`);
    content.push({ type: 'text', text: `Страница ${page.pageNumber} (ширина ${page.width} px, височина ${page.height} px):` });
    content.push({ type: 'image', source: { type: 'base64', media_type: mediaType satisfies ImageType, data: Buffer.from(page.bytes).toString('base64') } });
  }
  content.push({ type: 'text', text: 'Прочети документите от тези страници.' });
  return {
    model,
    max_tokens: MAX_TOKENS,
    thinking: { type: 'adaptive' },
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCAN_OUTPUT_SCHEMA } },
    system: [{ type: 'text', text: SCAN_PROMPT, cache_control: { type: 'ephemeral' } }],
    messages: [{ role: 'user', content }],
  };
}

// The scanner that asks Claude (the spec „Сканирането“): the pages go as images, the answer comes by a JSON schema and
// is checked once more here. The key and the content of a document are never logged: only the model, the version of the
// prompt and the tokens.
export class ClaudeScanner implements ExpenseScanner {
  private readonly client: Anthropic;
  private readonly model: string;

  constructor(options: ClaudeScannerOptions) {
    this.model = options.model;
    this.client = new Anthropic({ apiKey: options.apiKey, timeout: TIMEOUT_MS, maxRetries: MAX_RETRIES, ...(options.baseURL === undefined ? {} : { baseURL: options.baseURL }) });
  }

  async scan(input: ScanInput): Promise<ScanResult> {
    // A stream: an answer after long thinking does not hit the timeout of a waiting request.
    const message = await this.client.messages.stream(scanRequestOf(this.model, input)).finalMessage();
    const { usage } = message;
    jobLog.log({
      event: 'expense.scan-usage',
      model: message.model,
      prompt: SCAN_PROMPT_VERSION,
      pages: input.pages.length,
      stop: message.stop_reason,
      inputTokens: usage.input_tokens,
      outputTokens: usage.output_tokens,
      cacheReadTokens: usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
    });
    // A refusal comes as an answer (HTTP 200), with nothing to read in it.
    if (message.stop_reason === 'refusal') throw new ScanRefusedError(message.stop_details?.category ?? null);
    if (message.stop_reason !== 'end_turn') throw new Error(`The scan did not end: ${message.stop_reason ?? 'no stop reason'}`);
    // Thinking blocks may come before the answer: the answer is the text.
    const text = message.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('');
    return scanResultOf(wireScanSchema.parse(JSON.parse(text)), input.pages);
  }
}
