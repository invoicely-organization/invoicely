// A workspace of GET /me as the choice of the start sees it: whether the user created it, and how many companies he
// sees in it (undefined while that is not known yet).
interface StartCandidate {
  readonly id: string;
  readonly own: boolean;
  readonly companies: number | undefined;
}

// The workspace that opens after the login (the spec, story 5): the own one when it has companies, else the first
// one (in the order of GET /me) where the user sees companies, else the own empty one. Undefined while a count that
// decides it is not known yet, so the screen waits rather than open one workspace and jump to another.
export function startWorkspaceId(workspaces: readonly StartCandidate[]): string | undefined {
  const own = workspaces.find((w) => w.own);
  if (own !== undefined) {
    if (own.companies === undefined) return undefined;
    if (own.companies > 0) return own.id;
  }
  for (const w of workspaces) {
    if (w.companies === undefined) return undefined;
    if (w.companies > 0) return w.id;
  }
  return own?.id ?? workspaces[0]?.id;
}
