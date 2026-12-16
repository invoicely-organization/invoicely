// A workspace of GET /me as the choice of the start sees it: whether the user created it, and how many companies he
// sees in it.
interface StartCandidate {
  readonly id: string;
  readonly own: boolean;
  readonly companies: number;
}

// The workspace that opens after the login (the spec, story 5): the own one when it has companies, else the first
// one (in the order of GET /me) where the user sees companies, else the own empty one.
export function startWorkspaceId(workspaces: readonly StartCandidate[]): string | undefined {
  const own = workspaces.find((w) => w.own);
  if (own !== undefined && own.companies > 0) return own.id;
  return workspaces.find((w) => w.companies > 0)?.id ?? own?.id ?? workspaces[0]?.id;
}
