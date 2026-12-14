# Issue tracker: Linear

Issues and specs for this repo live in Linear, team **INV** (Invoicely). Use the Linear MCP tools
(`mcp__claude_ai_Linear__*`); they take human-readable references: `INV-123`, team `INV`, `me`.

## Conventions

- **Create an issue**: check for duplicates with `list_issues` (team `INV`, `query`) first, then `save_issue` with
  `team: "INV"`, `title`, `description` (Markdown, real newlines). Put agent-only detail (plans, file lists, logs) in a
  collapsible `>>> Agent notes` … `>>>` section at the end of the description.
- **Read an issue**: `get_issue` for the body, plus `list_comments` for the discussion (`get_issue` has no comments).
- **List issues**: `list_issues` with `team: "INV"` and `label`, `state`, `assignee` or `query` filters. Follow
  `cursor` while `hasNextPage` is true.
- **Make an issue a sub-issue of a parent**: `save_issue` with `parentId: "INV-<parent>"`.
- **Comment on an issue**: `save_comment` with the issue id.
- **Apply / remove labels**: `save_issue` with `addLabels` / `removeLabels`. Never pass `labels`, which replaces the
  whole set and drops the other labels.
- **Close**: comment, then `save_issue` with `state: "Done"`. For won't-fix: add the `wontfix` label and set
  `state: "Canceled"`. For duplicates: `state: "Duplicate"` and link the original.

Statuses in INV: Backlog, Ready, In Progress, In Review, Done, Canceled, Duplicate. Labels and statuses are
per team; check `list_issue_labels` / `list_issue_statuses` for `INV` before using a new one.

Issue titles and descriptions are in Bulgarian, like the screen texts; code names stay in English. Branches and PRs
reference the issue id (`INV-123: …`) so the GitHub integration links them.

## Projects and the initiative

v1 work sits under one initiative, **Invoicely v1**. Each spec gets its own project under that initiative, and the
spec's tickets go in the same project.

- **A new spec** (`/to-spec`): create its project first with `save_project` (`name` in Bulgarian, short, e.g.
  „Фактура за продажба“; `addTeams: ["INV"]`; `addInitiatives: ["Invoicely v1"]`; `state: "planned"`), then create
  the spec issue with `project` set to it. Create a project only when its spec exists, never ahead of time.
- **Tickets of a spec** (`/to-tickets`): pass the spec's `project` on every ticket as well as `parentId`. Linear does
  not copy the project from the parent.
- **Not in a project**: the closed Wayfinder map and its tickets, and issues from `/triage` until they belong to a
  spec.

## When a skill says "publish to the issue tracker"

Create a Linear issue in team INV, in the project of the spec it belongs to (see above).

## When a skill says "fetch the relevant ticket"

Read it as in **Read an issue** above.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single parent issue with **child** issues as tickets.

- **Map**: an INV issue labelled `wayfinder:map`, holding the Notes / Decisions-so-far / Fog body.
- **Child ticket**: a sub-issue of the map (`parentId`). Labels: `wayfinder:<type>`
  (`research`/`prototype`/`grilling`/`task`). Once claimed, the ticket is assigned to the driving dev. Create a
  `wayfinder:*` label in INV (`create_issue_label`) the first time it is needed.
- **Blocking**: Linear's native "blocked by" relation (`save_issue` with `blockedBy`). A ticket is unblocked when
  every blocker is Done or Canceled.
- **Frontier query**: `list_issues` for the map's open children (state not Done/Canceled/Duplicate), drop any with an
  open blocker or an assignee; first in map order (sub-issue order) wins.
- **Claim**: `save_issue` with `assignee: "me"`, the session's first write.
- **Resolve**: `save_comment` with the answer, then `state: "Done"`, then append a context pointer (gist + link) to the
  map's Decisions-so-far.
