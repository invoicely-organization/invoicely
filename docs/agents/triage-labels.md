# Triage Labels

The skills speak in terms of five canonical triage roles. This file maps those roles to the actual label strings used
in Linear team INV.

| Label in mattpocock/skills | Label in our tracker | Meaning                                  |
| -------------------------- | -------------------- | ---------------------------------------- |
| `needs-triage`             | `needs-triage`       | Maintainer needs to evaluate this issue  |
| `needs-info`               | `needs-info`         | Waiting on reporter for more information |
| `ready-for-agent`          | `ready-for-agent`    | Fully specified, ready for an AFK agent  |
| `ready-for-human`          | `ready-for-human`    | Requires human implementation            |
| `wontfix`                  | `wontfix`            | Will not be actioned                     |

The two category roles: `bug` is the label `bug` in INV; `enhancement` has no label yet (create it in INV the first
time it is needed).

When a skill mentions a role (e.g. "apply the AFK-ready triage label"), use the corresponding label string from this
table. Add and remove them with `addLabels` / `removeLabels`, never `labels`.

Triage labels don't move the issue's status: `ready-for-agent` does not set **Ready**. Only closing sets a status
(Done, Canceled, Duplicate; see `issue-tracker.md`).

Edit the "Label in our tracker" column to match whatever vocabulary you actually use.
