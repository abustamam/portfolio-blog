---
name: review-pr
description: Review an open pull request by number from the main checkout, with nothing checked out. Fetches the PR's branch, diffs it against origin/main, finds the originating issue, and runs the code-review skill's two axes (Standards, Spec) against that diff. Prints a risk-category hint (and whether a `**Risk review**` record is on the PR) when the diff touches the web server config, a public write path, a migration or the deploy chain, and for a migration whether the PR body carries a `## Prod check`. Use when the user says "review PR 182", "/review-pr 182", or wants a wave's PRs reviewed before merge.
---

# Review a PR

Ported from tm-scheduler on 2026-12-09; the risk table is this repo's.

`/code-review` diffs a fixed point against `HEAD`. From the main checkout `HEAD` is `main`, so
pointing it at a PR sees nothing. This skill builds the diff the other way round, from the PR's
branch as it sits on `origin`, and hands it to the same two axes. Nothing is checked out, so the
main checkout is never touched and no worktree is needed.

## Process

### 1. Resolve the PR

```bash
gh pr view <N> --json number,title,state,isCrossRepository,headRefName,baseRefName,body,url \
  --jq '{number,title,state,fork:.isCrossRepository,head:.headRefName,base:.baseRefName,url,body}'
git fetch origin "<base>" "<head>" --quiet
git diff --stat "origin/<base>...origin/<head>"
```

Stop with a clear message if the PR does not exist, is not open, comes from a fork
(`isCrossRepository: true`, so its branch is not on `origin` and the fetch above cannot see it;
external PRs are not a review surface here), or the diff is empty. A bad ref should fail here,
not inside two parallel sub-agents.

Capture two commands once and pass them verbatim to every sub-agent. Never `HEAD`:

- diff: `git diff origin/<base>...origin/<head>`
- commits: `git log origin/<base>..origin/<head> --oneline`

### 2. Find the spec

Take the first of these that yields an issue:

1. `Closes #N` / `Fixes #N` / `Resolves #N` in the PR body. This is the convention here. A PR
   without one leaves its issue open and re-dispatchable once the branch is deleted on merge, so
   its absence is itself a finding: report it under Spec. The one exception is a body that says
   the maintainer asked for the work directly with no issue (CLAUDE.md's "Pull requests" allows
   it); then the body's own statement of intent is the spec, and list items 2 and 3 below (the
   issue lookup) are skipped. Step 3, the hint, still runs.
2. The trailing number on the branch name (`feat/<slug>-<issue>`; two trailing numbers are two
   issues).
3. `#N` references in the commit messages.

Then cross-check the body against the branch. Wave agents share a scratchpad and one PR has been
opened with a sibling's body, which would close the wrong issue and re-dispatch this one. Every
closing keyword the lookup accepts (`Closes`/`Fixes`/`Resolves`) must name an issue the branch's
trailing number(s) name, and a two-issue branch (`feat/x-137-141`) must carry a closing keyword
for each. A branch with no trailing number whose body says the work was asked for directly is
not a mismatch. Report a mismatch under Spec, naming both numbers (body's and branch's).

Fetch each with `gh issue view <N> --comments`. If none resolves, the Spec axis reports "no spec
available" rather than guessing.

### 3. Print the risk-category hint

List the changed files. If any match, print one line before dispatching:

| Path | Category |
|---|---|
| `nginx.conf` | web server config: redirects and headers on every response |
| `services/*/src/` | public write path: these services accept unauthenticated posts, store names and contacts, and take the Stripe webhook |
| `services/*/migrations/`, `services/*/schema.sql` | migration |
| `services/n8n-intake/workflows/`, `services/n8n-intake/businesses/` | the intake workflow that mails customers and the owner |
| `.github/workflows/`, `Dockerfile`, `services/*/Dockerfile` | deploy chain: a push to `main` deploys |

> Risk category touched (<category>). CLAUDE.md's review table says run gstack `/review` in the
> PR's worktree as well. This skill does not replace it.

One of CLAUDE.md's categories has no path: a page change that makes a form post somewhere new,
or drops its `method="post"`, lives in any `.astro` file. So a silent hint is not a clean bill;
read the Spec axis's summary of what the diff does with that in mind. The categories and the
reason each is on the list live in CLAUDE.md's "Which review"; this table mirrors the ones that
have paths and changes with it.

**A migration.** When the diff adds or changes a file under `services/*/migrations/`, the same
hint also says whether the PR body has a `## Prod check`. A migration here is applied by hand to
the live database (`docs/n8n-intake-setup.md`), and nothing afterwards asks what it did there.

```bash
git diff --name-only --diff-filter=AM "origin/<base>...origin/<head>" -- 'services/*/migrations/*.sql'
```

- **Nothing printed:** add no line.
- **A file printed and `body` from step 1 has no line that is exactly `## Prod check`** (trailing
  whitespace allowed; the heading text is the contract, so other wording or another level does
  not count): print one line.

  > Migration (`<file>`) and the PR body has no `## Prod check` section. It carries the read-only
  > SQL to run after the migration is applied and the result that means "as intended"
  > (`docs/agents/worktrees-and-landing.md`).

- **A file printed and the body has the heading:** print one line saying so, as the reminder that
  the check is owed after the maintainer applies the migration.

**Whether the risk review happened.** Whenever any row above matched, look for the record
(`docs/agents/worktrees-and-landing.md`, "Risk review"). It is a PR comment only; the PR body is
not read.

```bash
gh api --paginate repos/abustamam/portfolio-blog/issues/<N>/comments --jq '.[] | {id, updated_at, body}'
```

Consider only comments whose body's FIRST line is exactly `**Risk review**`, and read the Codex
line within that same comment. It must be exactly one line, `- Codex: ran` or
`- Codex: fell back — <reason>`. Print one more line:

- **No such comment:**

  > No risk review recorded: run gstack `/review` in the PR's worktree before merging, then
  > post the `**Risk review**` comment.

- **Exactly one such comment, with `- Codex: ran`:** `Risk review recorded (Codex: ran).`
- **Anything else** (a `fell back` line, a missing or malformed Codex line, anything other than
  the pinned two forms, or more than one `**Risk review**` comment, since a re-run edits the
  record in place and never adds a second): flag it, do not pass it.

  > Risk review recorded, but Codex fell back, or the record is unreadable or duplicated.
  > Re-run it and edit the one record.

A hint only, like the `## Prod check` line: the merge decision is the maintainer's. The record
is self-reported, so this checks that the review was claimed, not that it was good.

### 4. Run the two axes

Follow `.claude/skills/code-review/SKILL.md` steps 3 to 5 exactly (the smell baseline, the two
sub-agent briefs, the side-by-side aggregation) with these substitutions:

- The diff command and commit list are the `origin/<base>...origin/<head>` forms from step 1.
- The spec is what step 2 found. If the PR body lists deviations from that spec, hand them to the
  Spec sub-agent as acknowledged: it checks that the diff is coherent with them, and does not
  report them again as scope creep.
- The Standards source is `CODING_STANDARDS.md` at the repo root. It is short; where it says
  nothing, the code-review skill's smell baseline is the whole Standards axis.

### 5. Report

The code-review skill's format: `## Standards`, `## Spec`, one summary line per axis, no
cross-axis ranking. Put the PR number and URL at the top and the risk hint (with its
`## Prod check` line, if step 3 printed one), or its absence, beneath. Post nothing to GitHub
unless asked.
