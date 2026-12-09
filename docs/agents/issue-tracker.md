# Issue tracker: GitHub

Issues and PRDs for this repo live as GitHub issues in `abustamam/portfolio-blog`. Use the `gh`
CLI for all operations.

Ported from tm-scheduler on 2026-12-09. Figures tagged with an earlier date, and anything
called "tm-scheduler #N", were measured there and are kept as the reason for a rule, not as
facts about this tracker.

## Conventions

- **Create an issue**: `gh issue create --title "..." --body "..."`. Use a heredoc for multi-line bodies.
- **Read an issue**: `gh issue view <number> --comments`, filtering comments by `jq` and also fetching labels.
- **List issues**: `gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'` with appropriate `--label` and `--state` filters.
- **Comment on an issue**: `gh issue comment <number> --body "..."`
- **Apply / remove labels**: `gh issue edit <number> --add-label "..."` / `--remove-label "..."`
- **Close**: `gh issue close <number> --comment "..."`

Infer the repo from `git remote -v` — `gh` does this automatically when run inside a clone.

## Pull requests as a triage surface

**PRs as a request surface: no.** _(Set to `yes` if this repo treats external PRs as feature requests; `/triage` reads this flag.)_

When set to `yes`, PRs run through the same labels and states as issues, using the `gh pr` equivalents:

- **Read a PR**: `gh pr view <number> --comments` and `gh pr diff <number>` for the diff.
- **List external PRs for triage**: `gh pr list --state open --json number,title,body,labels,author,authorAssociation,comments` then keep only `authorAssociation` of `CONTRIBUTOR`, `FIRST_TIME_CONTRIBUTOR`, or `NONE` (drop `OWNER`/`MEMBER`/`COLLABORATOR`).
- **Comment / label / close**: `gh pr comment`, `gh pr edit --add-label`/`--remove-label`, `gh pr close`.

GitHub shares one number space across issues and PRs, so a bare `#42` may be either — resolve with `gh pr view 42` and fall back to `gh issue view 42`.

## When a skill says "publish to the issue tracker"

Create a GitHub issue.

## When a skill says "fetch the relevant ticket"

Run `gh issue view <number> --comments`.

## Who files, and what an agent-filed issue looks like

The maintainer is the intake. An agent files an issue only for a user-visible bug, data loss or
corruption, a security hole, or a dev-ex bug (a defect in the repo's own tooling) that lies
outside the files its PR touches; the full rule is "What earns an issue" in `CLAUDE.md`. Search before filing:
`gh issue list --state all --search "<file path>"` for the file the finding is in. Read the
candidates; one is a match only if it is the same underlying bug (a shared path alone is
not). An open match gets a comment instead of a new issue; a closed match is named in the
agent's final message, and if the bug is back, a new issue links it. (In tm-scheduler two
agents filed one bug four days apart.) The issue that is filed:

- opens with the line `Found by an agent while working on #N` (or `… while <what the maintainer
  asked>` when there was no issue), so the grep below can count it;
- carries `needs-triage` and a category label, nothing more. `ready-for-agent` is applied at the
  maintainer's direction only: `/spec` output, `/triage`, or "move #N to ready-for-agent".

## Health

Three numbers, one command each, run at `/retro` or whenever the queue feels wrong. The first two
want to stay small; a rise means the pipeline has started generating its own input again. The third
wants to be zero.

Issues an agent filed in the last 7 days:

```bash
gh issue list --state all --limit 500 \
  --search "created:>=$(date -u -d '7 days ago' +%F 2>/dev/null || date -u -v-7d +%F)" \
  --json body -q '[.[] | select(.body | test("^Found by an agent"))] | length'
```

Closed issues in the last 30 days, built against declined. A tracker that never says no is building
everything anyone noticed. This goes through the API because `gh issue list --json stateReason`
is rejected by the gh on the Linux machine (2.46.0, MEASURED 2026-12-09):

```bash
gh api -X GET search/issues --paginate \
  -f q="repo:abustamam/portfolio-blog is:issue is:closed closed:>=$(date -u -d '30 days ago' +%F 2>/dev/null || date -u -v-30d +%F)" \
  --jq '.items[].state_reason' | sort | uniq -c
```

Open issues carrying no state label. These are invisible to triage: `/triage` works the
`needs-triage` queue and `batch:issues` works `ready-for-agent`, so an issue in neither is in no
queue at all and is found only by someone scrolling the tracker. The state set is the five state
labels plus `tracking`; see `docs/agents/triage-labels.md`:

```bash
gh issue list --state open --limit 500 --json number,labels \
  -q '[.[] | select([.labels[].name] | any(IN("needs-triage","needs-info","ready-for-agent","ready-for-human","wontfix","tracking")) | not)] | length'
```

Baseline, MEASURED 2026-12-09, the day the labels were created: 0 agent-filed (the convention
starts that day); 49 closed `completed` and 0 `not_planned` in the 30 days before; and 0 open
issues without a state label, after the 14 open issues were each given `needs-triage`.

## Body conventions `batch:issues` reads

`bun run batch:issues` (`scripts/batch-issues.ts`) parses two things out of an issue
body when planning collision-free waves. Write issues so it can see them, rather than fixing
plans by hand after "NEEDS A FILE PATH" or a dependency violation comes back.

- **Files.** A `## Files` heading (any level — `## Files`, `### Files`, …; `## Files Reference`,
  the heading gstack `/spec` writes above its file table, counts too) marks the section
  listing every path the issue will change; it runs to the next heading at the same level or
  higher. With no such heading, the whole body is scanned instead, which can pick up a path the
  issue only *mentions* rather than one it edits — so add the heading once an issue names more
  than one file. MEASURED 2026-12-09 on four open issues written before this convention: one
  cited no path at all and one cited four paths that do not exist here, so the heading is what
  makes an issue plannable.
- **What a path may be.** A file under one of the roots in `CITED_ROOTS`
  (`scripts/lib/issue-batching.ts`: `src`, `scripts`, `services`, `kits`, `tests`, `docs`,
  `design`, `notes`, `plans`, `public`, `.claude`, `.agents`, `.github`) with a listed
  extension, a `Dockerfile` or `Caddyfile` under one, or one of the allowlisted root files
  (`CLAUDE.md`, `package.json`, `nginx.conf`, `astro.config.mjs` and so on). An Astro route
  with brackets, `src/pages/ai-guides/[...slug].astro`, is read whole. Anything else in a
  `## Files` section is printed as "not a path the batcher reads" and takes no part in the
  plan.
- **Agent Brief vs `## Files`.** The vendored triage skill's Agent Brief
  (`.agents/skills/triage/AGENT-BRIEF.md`) describes behaviour and stays path-free; that rule is
  unchanged. The issue's `## Files` section is a separate thing: the change-set claim
  `batch:issues` plans waves from, and it remains required. The two do not conflict; the brief says
  what to build, `## Files` says where the change lands.
- **Dependencies.** `blocked by #N`, `depends on #N`, `requires #N`, and `land #N first` all mean
  *this issue must land after #N*; `blocks #N` means the reverse. The phrase may be followed by
  any mix of `:`, `*`, `_` and spaces (at least one) before the first `#N`, so `**Depends on:** #N`,
  `Blocked by: #N` and `_Requires_ #N` all parse, and `requires#N` does not. Every `#N` in the
  list after it counts when joined by `,`, `and`, `&`, `/` or `or` (an `or` join counts every
  number as a blocker, the conservative reading). A parenthetical after a number (`#5 (schema)`)
  does not end the list, but numbers inside it are not blockers (`depends on #5 (see #9)` blocks
  on #5 only). Any other token ends the list (`depends on #5 for the schema; see also #6` blocks
  on #5 only), and so does a blank line. `blocks #A and #B` reads the same way.
  A bare `#N` elsewhere in the
  body is an ordinary cross-reference and creates no dependency — issues here cite each other
  constantly, and treating every mention as one would serialise most of the backlog.
  A phrase inside a fenced block, a non-alert `>` blockquote or an inline code span is read as
  quoting someone else: it is skipped, and reported as ignored in the plan. Double quotes are not
  stripped. A report of ANOTHER issue's dependency written in plain prose still counts as this
  issue's own, so put it in a code span or drop the `#`.

## The import graph `batch:issues` builds

An issue citing a file that 10 or more other files import is placed in SERIAL, because a change
there is not confined to its own diff. MEASURED 2026-12-09 at commit `7cbea43`: 265 files can
carry an import, 414 relative specifiers, 411 resolved (the other three are strings inside two
test files, not imports). Seven files reach the threshold:

| Importers | File |
|---|---|
| 19 | `src/layouts/BaseLayout.astro` |
| 18 | `src/components/guides/Term.astro` |
| 14 | `src/consts/aiCohort.ts` |
| 14 | `src/consts/guides/aiTools.ts` |
| 13 | `src/utils/guideStore.ts` |
| 11 | `src/utils/content.ts` |
| 11 | `src/utils/promptBuilder.ts` |

What this cannot see: a page that reads another through a content collection or a glob
(`getCollection`, `import.meta.glob`) is not an import edge, so `src/content/**` files have no
importers here however many pages render them. Two issues editing the same content file still
collide on the path.

## Why agent findings do not become queue items

The reason was measured in tm-scheduler. Of the 65 issues closed there in the 30 days to
2026-09-07, 63 closed COMPLETED and 2 NOT_PLANNED: nothing in the pipeline ever said no, so
everything an agent noticed got built. This tracker has the same shape (MEASURED 2026-12-09: 49
closed `completed`, 0 `not_planned`, in 30 days). What is ASSUMED is the cause: nobody has
counted how many of those 49 an agent filed, because no issue here was marked that way before
that date. The repo that batcher was
ported from measured the same shape, found about two follow-ups per merged PR feeding its planner
of which roughly one in eighteen was a bug a user could hit, and deleted the apparatus. What goes
is every path by which an agent's observation becomes a queue item without the maintainer
deciding to want it. The health commands above check the rule is holding.
