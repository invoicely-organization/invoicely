// `pnpm --filter @invoicely/api scan:accuracy [файл ...]`: scans the sample files of the repo with Claude and prints
// what was read against what each holds, as Markdown for a comment in the spec. It needs ANTHROPIC_API_KEY (and takes
// ANTHROPIC_MODEL, and ANTHROPIC_BASE_URL for another address of the API), costs real requests, and is never part of
// CI. It ends with code 1 when a field was read wrong or a scan failed.
import { DEFAULT_SCAN_MODEL } from '../../common/config/index.js';
import { ClaudeScanner } from './claude-scanner.js';
import { accuracyReport, measureAccuracy } from './scan-accuracy.js';
import { SCAN_PROMPT_VERSION } from './scan-prompt.js';

async function main(): Promise<void> {
  const apiKey = (process.env['ANTHROPIC_API_KEY'] ?? '').trim();
  if (apiKey === '') {
    console.error('scan:accuracy needs ANTHROPIC_API_KEY.');
    process.exitCode = 2;
    return;
  }
  const model = (process.env['ANTHROPIC_MODEL'] ?? '').trim() || DEFAULT_SCAN_MODEL;
  const baseURL = (process.env['ANTHROPIC_BASE_URL'] ?? '').trim();
  const scanner = new ClaudeScanner({ apiKey, model, ...(baseURL === '' ? {} : { baseURL }) });
  const run = await measureAccuracy(scanner, undefined, process.argv.slice(2));
  console.log(accuracyReport(run, { model, prompt: SCAN_PROMPT_VERSION }));
  if (run.failed.length > 0 || run.rows.some((row) => !row.ok)) process.exitCode = 1;
}

void main();
