// INV-94 К9: the letters in the local mailbox of Supabase (Mailpit; Inbucket on an older CLI). Returns the
// confirmation link of the letter sent to an address.
import { setTimeout as sleep } from 'node:timers/promises';
import { mailUrl } from './env';

interface MailpitList {
  messages?: { ID: string }[];
}
interface MailpitMessage {
  Text?: string;
  HTML?: string;
}
interface InbucketItem {
  id: string;
}
interface InbucketMessage {
  body?: { text?: string; html?: string };
}

async function mailpitBodies(email: string): Promise<string[] | undefined> {
  const q = encodeURIComponent(`to:"${email}"`);
  const res = await fetch(`${mailUrl()}/api/v1/search?query=${q}`);
  if (res.status === 404) return undefined;
  if (!res.ok) throw new Error(`Mailpit search: HTTP ${res.status}`);
  const list = (await res.json()) as MailpitList;
  const out: string[] = [];
  for (const m of list.messages ?? []) {
    const r = await fetch(`${mailUrl()}/api/v1/message/${m.ID}`);
    if (!r.ok) continue;
    const msg = (await r.json()) as MailpitMessage;
    out.push(`${msg.HTML ?? ''}\n${msg.Text ?? ''}`);
  }
  return out;
}

async function inbucketBodies(email: string): Promise<string[]> {
  const box = encodeURIComponent(email.split('@')[0] ?? email);
  const res = await fetch(`${mailUrl()}/api/v1/mailbox/${box}`);
  if (!res.ok) return [];
  const items = (await res.json()) as InbucketItem[];
  const out: string[] = [];
  for (const it of items) {
    const r = await fetch(`${mailUrl()}/api/v1/mailbox/${box}/${it.id}`);
    if (!r.ok) continue;
    const msg = (await r.json()) as InbucketMessage;
    out.push(`${msg.body?.html ?? ''}\n${msg.body?.text ?? ''}`);
  }
  return out;
}

const decode = (s: string) => s.replace(/&amp;/g, '&').replace(/&#x3D;|&#61;/g, '=');

export function linksIn(body: string): string[] {
  return [...body.matchAll(/https?:\/\/[^\s"'<>()]+/g)].map((m) => decode(m[0]));
}

// Waits up to `timeoutMs` for a letter to `email` and returns its confirmation link (Supabase: /auth/v1/verify?...).
export async function confirmationLink(email: string, timeoutMs = 30_000): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const bodies = (await mailpitBodies(email)) ?? (await inbucketBodies(email));
    for (const body of bodies) {
      const links = linksIn(body);
      const link = links.find((l) => /\/verify\b/.test(l)) ?? links.find((l) => /[?&](token|token_hash)=/.test(l));
      if (link) return link;
    }
    await sleep(500);
  }
  throw new Error(`no letter with a confirmation link reached ${email} in the local mailbox within ${timeoutMs} ms`);
}
