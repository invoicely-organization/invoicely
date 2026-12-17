// A fake of the Messages API of Claude for the tests and for the proof of the command for the accuracy: a local HTTP
// server that answers POST /v1/messages with a stream of events as the real one sends them (message_start, the
// blocks, message_delta, message_stop). It keeps every request body, so a test can look at what was sent. Never part
// of the built api.
import { type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface FakeAnswer {
  // The JSON the model answers with; not given for a refusal.
  readonly json?: unknown;
  readonly stopReason?: 'end_turn' | 'refusal' | 'max_tokens';
  readonly refusalCategory?: string | null;
  readonly cacheReadTokens?: number;
}

export interface FakeMessagesApi {
  readonly url: string;
  // The bodies of the requests, in the order they came.
  readonly requests: Record<string, unknown>[];
  readonly keys: string[];
  close(): Promise<void>;
}

function events(model: string, answer: FakeAnswer): string {
  const stop = answer.stopReason ?? 'end_turn';
  const text = answer.json === undefined ? '' : JSON.stringify(answer.json);
  const half = Math.ceil(text.length / 2);
  const out: [string, unknown][] = [
    [
      'message_start',
      {
        type: 'message_start',
        message: {
          id: 'msg_fake', type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, stop_details: null,
          usage: { input_tokens: 1200, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: answer.cacheReadTokens ?? 0 },
        },
      },
    ],
  ];
  if (stop !== 'refusal') {
    // The model thinks first: the answer is not the first block.
    out.push(['content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } }]);
    out.push(['content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'fake' } }]);
    out.push(['content_block_stop', { type: 'content_block_stop', index: 0 }]);
    out.push(['content_block_start', { type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } }]);
    // An answer cut at the limit of tokens is half a JSON.
    const parts = stop === 'max_tokens' ? [text.slice(0, half)] : [text.slice(0, half), text.slice(half)];
    for (const part of parts) out.push(['content_block_delta', { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: part } }]);
    out.push(['content_block_stop', { type: 'content_block_stop', index: 1 }]);
  }
  out.push([
    'message_delta',
    {
      type: 'message_delta',
      delta: { stop_reason: stop, stop_sequence: null, stop_details: stop === 'refusal' ? { type: 'refusal', category: answer.refusalCategory ?? null, explanation: null } : null },
      usage: { output_tokens: 300 },
    },
  ]);
  out.push(['message_stop', { type: 'message_stop' }]);
  return out.map(([event, data]) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`).join('');
}

/** Starts the fake on a free port of this machine. `answer` gives what the model says to a request. */
export async function startFakeMessagesApi(answer: (body: Record<string, unknown>) => FakeAnswer): Promise<FakeMessagesApi> {
  const requests: Record<string, unknown>[] = [];
  const keys: string[] = [];
  const server: Server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      if (request.method !== 'POST' || request.url !== '/v1/messages') {
        response.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ type: 'error', error: { type: 'not_found_error', message: 'Not found' } }));
        return;
      }
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
      requests.push(body);
      keys.push(String(request.headers['authorization'] ?? request.headers['x-api-key'] ?? '').replace(/^Bearer /, ''));
      response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      response.end(events(String(body['model']), answer(body)));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    keys,
    close: () => new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve()))),
  };
}
