// INV-94 К3: when a scenario fails, the output names the scenario and the step ("S-01, стъпка 3"), the page address
// and the error with the expected text. The scenario number comes from the test title ("S-01 ..."), the step from the
// first failed `test.step('3. ...')`. Nothing typed into the page is printed (К15).
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';
import type { FullResult, Reporter, TestCase, TestResult, TestStep } from '@playwright/test/reporter';

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');
const plain = (s: string): string => s.replace(ANSI, '');

function failedStep(steps: readonly TestStep[]): TestStep | undefined {
  for (const step of steps) {
    if (step.category === 'test.step' && step.error !== undefined) return failedStep(step.steps) ?? step;
  }
  return undefined;
}

function where(test: TestCase, result: TestResult): string {
  const scenario = /^(S-\d+)/.exec(test.title)?.[1] ?? test.title;
  const step = failedStep(result.steps);
  const n = step === undefined ? undefined : /^(\d+)\./.exec(step.title)?.[1];
  return n === undefined ? scenario : `${scenario}, стъпка ${n}`;
}

export default class ScenarioReporter implements Reporter {
  private failed = 0;

  onTestEnd(test: TestCase, result: TestResult): void {
    if (result.status === test.expectedStatus || result.status === 'skipped') return;
    this.failed += 1;
    const lines = [`\n✘ ${where(test, result)}: ${test.title} (${test.location.file.split(/[/\\]/).slice(-2).join('/')})`];
    const step = failedStep(result.steps);
    if (step !== undefined) lines.push(`  Стъпка: ${step.title}`);
    for (const a of result.attachments) {
      if (a.name === 'адрес на страницата' && a.body !== undefined) lines.push(`  Адрес на страницата: ${a.body.toString('utf8')}`);
    }
    for (const error of result.errors) {
      const message = plain(error.message ?? error.value ?? '').trim();
      if (message !== '') lines.push(...message.split('\n').map((l) => `  ${l}`));
    }
    process.stdout.write(`${lines.join('\n')}\n`);
    // The short form for the end of the output of `pnpm e2e` (tools/e2e/run.mjs prints it after the api log).
    this.summary.push(lines.slice(0, 12).join('\n'));
  }

  private readonly summary: string[] = [];

  onEnd(result: FullResult): void {
    if (this.failed === 0) return;
    process.stdout.write(`\nПаднали сценарии: ${this.failed} (${result.status})\n`);
    const dir = process.env['E2E_RESULTS_DIR'];
    if (dir !== undefined && dir !== '') writeFileSync(join(dir, 'failures.txt'), `${this.summary.join('\n')}\n`);
  }

  printsToStdio(): boolean {
    return true;
  }
}
