# Triage Labels

Ten labels the pipeline reads. Ported from tm-scheduler on 2026-12-09, where the rule behind this
file was learned: on 2026-09-08 that tracker carried 21 labels and 12 of them were read by
nothing. **Before adding a label, name what will read it.** A label nothing reads is a label the
maintainer cannot steer by, and it costs a triage decision every time an issue passes through.

`/triage` expects every triaged issue to carry exactly one STATE label and one CATEGORY label. The
two SCHEDULING labels are neither, and the "exactly one of each kind" rule does not apply to them:
each sits alongside whatever state and category the issue already carries.

| Label             | Kind       | Meaning                                          | Consumer                                                                                  |
| ----------------- | ---------- | ------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| `needs-triage`    | state      | Maintainer needs to evaluate this issue          | `/triage`; the default state for an agent-filed issue (CLAUDE.md, "What earns an issue")    |
| `needs-info`      | state      | Waiting on reporter for more information         | `/triage`                                                                                   |
| `ready-for-agent` | state      | Fully specified, ready for an AFK agent          | `/spec` output; `bun run batch:issues`, where it is the default `--label`, so the plan IS this set |
| `ready-for-human` | state      | Requires human implementation                    | `/triage`; the `/grilling` → `/spec` path in CLAUDE.md's pipeline                           |
| `wontfix`         | state      | Will not be actioned                             | `/triage`                                                                                   |
| `tracking`        | state      | Umbrella issue; no implementation state applies  | The maintainer's convention. Counts as a state in the health command, so an umbrella issue is not reported as untriaged |
| `bug`             | category   | Something is broken                              | `/triage`                                                                                   |
| `enhancement`     | category   | New feature or improvement                       | `/triage`                                                                                   |
| `migration`       | scheduling | Landing this issue adds a numbered SQL migration | `MIGRATION_LABEL` / `isMigrationBearing`, `scripts/lib/issue-batching.ts`                   |
| `priority`        | scheduling | In front of a deadline, or on the revenue path   | `PRIORITY_LABEL` / `isPriority`, `scripts/lib/issue-batching.ts`                            |

The seven state and category names match `mattpocock/skills` one for one, which is the vocabulary
the vendored `/triage` skill speaks. When a skill mentions a role (for example "apply the
AFK-ready triage label"), use the corresponding label string from this table.

## Labels the pipeline does not read

The tracker also carries `documentation`, `duplicate`, `good first issue`, `help wanted`,
`invalid`, `question`, `launch` and `later`. Nothing in this pipeline reads them. They were left
in place on 2026-12-09 because deleting a label strips it from every closed issue that carried
it and cannot be undone; removing them is the maintainer's call. `documentation` is not a
category here: a docs issue is an `enhancement`, or a `bug` if the doc is wrong.

## Scheduling labels

Both are read by `bun run batch:issues`, and they answer different questions. `migration` says an
issue must run **alone**; `priority` says it must run **first**. An issue can carry both, and the
plan prints both tags on its line.

### `migration`: run alone

A labelled issue is placed serially rather than in a wave. A migration here is a numbered file
under `services/<service>/migrations/` that the maintainer applies by hand to the live database,
in order (`docs/n8n-intake-setup.md`). Two issues in one wave would each write the next number.
`isMigrationBearing` also treats a cited `services/*/migrations/` path as a signal, but that only
fires once the migration is written; an issue *proposing* one has no path to cite, which is why
the label carries the weight. Apply it at spec time, not after the fact.

### `priority`: run first

The planner orders labelled issues ahead of their arrival slot, in the serial section and in the
wave packing alike. It is a **tie-break on order only**: a priority issue that touches a
widely-imported file is still serial, a priority migration still runs alone, and a priority issue
blocked by a non-priority one still lands after its blocker. Going first and going alone are
different questions.

Urgency is not a property of the diff: two issues can cite identical files and one of them be the
only thing standing between a cohort and its start date. So nothing the planner computes can
infer this. It is applied only at the maintainer's direction: `/triage`, `/spec` output, or "mark
#N priority", exactly like `ready-for-agent`. An agent does not apply it to an issue it filed.

There is deliberately no P0-P3 ladder. One boolean is the smallest thing that fixed the failure
tm-scheduler measured (arrival order put its one revenue-path issue in wave 2 behind four polish
items); a ladder buys precision the backlog has not asked for and makes every triage a judgement
call about rungs.

## Who applies what

`ready-for-agent` and `priority` are the maintainer's labels. An agent applies either only when
directed (`/spec` output, `/triage`, "move #N to ready-for-agent"), never to an issue it filed from
its own observation; those arrive as `needs-triage` plus a category and stay there until the
maintainer moves them. See "Who files" in `docs/agents/issue-tracker.md`.
