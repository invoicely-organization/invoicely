// `pnpm test` with the root scripts `test:*` it calls put in their place, in order: CI runs those three as jobs side by
// side, and `pnpm test` runs them one after another.
export function testScript(scripts) {
  const inline = (body, seen) =>
    String(body ?? '').replace(/\bpnpm\s+(?:run\s+)?(test:[\w:.-]+)/g, (whole, name) =>
      seen.has(name) || typeof scripts[name] !== 'string' ? whole : inline(scripts[name], new Set([...seen, name])),
    );
  return inline(scripts.test, new Set(['test']));
}
