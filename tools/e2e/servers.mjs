// INV-94: the small HTTP servers of the local E2E stack, on this machine.
// - The Supabase gateway: one address for Supabase, as in a real project: /auth/v1/* goes to Auth (GoTrue). The api
//   and the web know Supabase only by this address (SUPABASE_URL, VITE_SUPABASE_URL).
// - The fake VIES (К7): GET {VIES_URL}/rest-api/ms/{prefix}/vat/{number} answers the record "{prefix}{number}" of
//   e2e/fixtures/vies.json ("BG{ЕИК}", and since INV-143 the VAT numbers of the other member states, "DE999000138"),
//   else the record "*", with its status and body. The api gets its address in VIES_URL.
import { readFileSync } from 'node:fs';
import { createServer, request as httpRequest } from 'node:http';
import { join } from 'node:path';
import { clearTimeout, setTimeout } from 'node:timers';
import { URL } from 'node:url';

export const VIES_FIXTURE = join('e2e', 'fixtures', 'vies.json');

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve(`http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`);
    });
  });
}

function close(server) {
  return new Promise((resolve) => {
    server.closeAllConnections?.();
    server.close(() => resolve());
  });
}

function cors(req) {
  const origin = req.headers.origin;
  return {
    'access-control-allow-origin': typeof origin === 'string' && origin !== '' ? origin : '*',
    'access-control-allow-credentials': 'true',
    'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'access-control-allow-headers': req.headers['access-control-request-headers'] ?? '*',
    'access-control-expose-headers': '*',
    'access-control-max-age': '600',
    vary: 'Origin',
  };
}

// The gateway in front of Auth. `authTarget()` gives the address of GoTrue once its container runs.
export async function startGateway(authTarget) {
  const server = createServer((req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors(req)).end();
      return;
    }
    const url = req.url ?? '/';
    const target = authTarget();
    if (!url.startsWith('/auth/v1/') && url !== '/auth/v1') {
      res.writeHead(404, { 'content-type': 'application/json', ...cors(req) }).end('{"message":"not found"}');
      return;
    }
    if (target === undefined) {
      res.writeHead(503, { 'content-type': 'application/json', ...cors(req) }).end('{"message":"auth is starting"}');
      return;
    }
    const t = new URL(target);
    const headers = { ...req.headers, host: t.host };
    const up = httpRequest(
      { hostname: t.hostname, port: t.port, path: url.slice('/auth/v1'.length) || '/', method: req.method, headers },
      (r) => {
        const out = {};
        for (const [k, v] of Object.entries(r.headers)) if (!k.startsWith('access-control-') && v !== undefined) out[k] = v;
        res.writeHead(r.statusCode ?? 502, { ...out, ...cors(req) });
        r.pipe(res);
      },
    );
    up.on('error', () => {
      if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json', ...cors(req) });
      res.end('{"message":"auth does not answer"}');
    });
    req.pipe(up);
  });
  const url = await listen(server);
  return { url, close: () => close(server) };
}

export async function startFakeVies(root) {
  const records = JSON.parse(readFileSync(join(root, VIES_FIXTURE), 'utf8'));
  const server = createServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0] ?? '/';
    const m = /^\/rest-api\/ms\/([A-Z]{2})\/vat\/([0-9A-Z]{2,13})$/.exec(path);
    if (req.method !== 'GET' || m === null) {
      res.writeHead(404, { 'content-type': 'application/json' }).end('{"errorWrappers":[{"error":"NOT_FOUND"}]}');
      return;
    }
    const record = records[`${m[1]}${m[2]}`] ?? records['*'];
    if (record === undefined) {
      res.writeHead(404, { 'content-type': 'application/json' }).end('{}');
      return;
    }
    // INV-82 К4: a record with `delayMs` answers only after that time (VIES that does not answer within 5 s).
    const answer = () => res.writeHead(record.status, { 'content-type': 'application/json' }).end(JSON.stringify(record.body));
    if (typeof record.delayMs === 'number' && record.delayMs > 0) {
      const timer = setTimeout(() => {
        if (!res.destroyed) answer();
      }, record.delayMs);
      res.on('close', () => clearTimeout(timer));
    } else {
      answer();
    }
  });
  const url = await listen(server);
  return { url, close: () => close(server) };
}
