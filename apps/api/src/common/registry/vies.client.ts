import { Logger } from '@nestjs/common';

// The answer of VIES for a Bulgarian VAT number (ADR-002 "Решени въпроси" т. 5: manual entry plus VIES).
// - found: VIES knows the number; the name and the address (one line, INV-82 "Какво правим") when it gives them;
// - not_found: VIES answered that the number is not registered for VAT;
// - unavailable: an error, an answer VIES does not stand behind, or no answer within the time (INV-82 К4).
export type ViesAnswer =
  | { readonly status: 'found'; readonly name: string | null; readonly address: string | null }
  | { readonly status: 'not_found' }
  | { readonly status: 'unavailable' };

// INV-82 К4: "VIES не отговори до 5 секунди".
export const VIES_TIMEOUT_MS = 5_000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// VIES writes "---" for a field it does not give; a multi-line address becomes one line.
function text(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const t = value
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .join(', ');
  return t === '' || t === '---' ? null : t;
}

// The client of VIES (ADR-011: the registry clients are in common/registry). It asks the REST service of VIES,
// GET {baseUrl}/rest-api/ms/BG/vat/{ЕИК}; in the E2E stack the base address is the fake VIES (tools/e2e).
export class ViesClient {
  private readonly logger = new Logger(ViesClient.name);

  constructor(
    private readonly baseUrl: string,
    private readonly timeoutMs: number = VIES_TIMEOUT_MS,
  ) {}

  async lookupBg(eik: string): Promise<ViesAnswer> {
    const url = `${this.baseUrl.replace(/\/$/, '')}/rest-api/ms/BG/vat/${encodeURIComponent(eik)}`;
    try {
      const res = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(this.timeoutMs) });
      if (!res.ok) {
        this.logger.warn(`VIES answered HTTP ${String(res.status)}`);
        return { status: 'unavailable' };
      }
      const body: unknown = await res.json();
      if (!isRecord(body)) return { status: 'unavailable' };
      if (body['isValid'] === true) return { status: 'found', name: text(body['name']), address: text(body['address']) };
      // isValid false is an answer only with userError INVALID; any other (MS_UNAVAILABLE, TIMEOUT, ...) is no answer.
      if (body['isValid'] === false && (body['userError'] === undefined || body['userError'] === 'INVALID')) {
        return { status: 'not_found' };
      }
      return { status: 'unavailable' };
    } catch (error) {
      this.logger.warn(`VIES did not answer: ${error instanceof Error ? error.name : 'unknown error'}`);
      return { status: 'unavailable' };
    }
  }
}
