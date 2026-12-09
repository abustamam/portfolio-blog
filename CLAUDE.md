## gstack (REQUIRED — global install)

**Before doing ANY work, verify gstack is installed:**

```bash
_GS=""
for _D in "${GSTACK_ROOT:-}" "$HOME/.claude/skills/gstack" "$HOME/.codex/skills/gstack" "$HOME/.factory/skills/gstack" "$HOME/.kiro/skills/gstack" "$HOME/.config/opencode/skills/gstack" "$HOME/.slate/skills/gstack" "$HOME/.cursor/skills/gstack" "$HOME/.openclaw/skills/gstack" "$HOME/.hermes/skills/gstack" "$HOME/.gbrain/skills/gstack" "$HOME/.copilot/skills/gstack" "$HOME/.gemini/antigravity-cli/skills/gstack" "$HOME/.gemini/skills/gstack" "$HOME/.gstack/repos/gstack"; do
  [ -z "$_GS" ] && [ -n "$_D" ] && [ -d "$_D/bin" ] && _GS="$_D"
done
[ -n "$_GS" ] && echo "GSTACK_OK: $_GS" || echo "GSTACK_MISSING"
```

If GSTACK_MISSING: STOP. Do not proceed. Tell the user:

> gstack is required for all AI-assisted work in this repo.
> Install it:
> ```bash
> git clone --depth 1 https://github.com/garrytan/gstack.git ~/.claude/skills/gstack
> cd ~/.claude/skills/gstack && ./setup --team
> ```
> Then restart your AI coding tool.

Do not skip skills, ignore gstack errors, or work around missing gstack.

Using gstack skills: After install, skills like /qa, /ship, /review
and /browse are available. Use /browse for all web browsing (Aside first, the bundled gstack browser as fallback).
Use the resolved install path above for gstack file paths
(default: ~/.claude/skills/gstack).

The Skill gate in .claude/settings.json runs .claude/hooks/check-gstack.cjs with
Node.js and blocks when it cannot run. If a skill is blocked with "node: not
found", tell the user to install Node.js (https://nodejs.org); if it is blocked
with "Cannot find module ... check-gstack.cjs", the hook file is missing from
this checkout. Do not work around either block.

Use the /browse skill from gstack for all web browsing. NEVER use mcp__claude-in-chrome__* tools — they are slow, unreliable, and not what this project uses.

Available gstack skills: /plan-ceo-review, /plan-eng-review, /review, /ship, /browse, /qa, /setup-browser-cookies, /retro

This repo does not vendor gstack; `.claude/skills/gstack/` is gitignored. If skills misbehave after an update, rerun `cd ~/.claude/skills/gstack && ./setup --team`.


## Sessions and agents cost tokens

This file rides in every call of every session and every subagent, so it holds only what every
session needs. The long version of each section is in `docs/agents/`, and each section names its
file. Read that file when you touch the area; do not paste it back here. The rules below were
ported from tm-scheduler on 2026-12-09; what was measured there, and what has not been measured
here, is in `docs/agents/token-usage.md`.

- **Dispatch implementation to the `implementer` agent** (`.claude/agents/implementer.md`,
  Sonnet), searches to `explorer` (Haiku). A wave agent is an implementer. The main session
  keeps the judgement: specs, review, the merge decision.
  A PreToolUse hook (`scripts/agent-model-guard.ts`) denies any Agent dispatch that names neither
  a `model` nor a pinned agent; it fails open on malformed input.
- **One wave or one issue per session, then hand off.**
- **Write or update the handoff before ANY wait for the maintainer's input**, including a
  question in chat, and when the session's work is done. A session idle for over an hour has
  lost its cache, and resuming it rebuilds the whole context. The handoff is what a fresh
  session starts from.
  - **Only the root session writes it.** Any agent with a parent that needs a decision returns
    at once with the question, options and recommendation as its result; the root batches every
    open question into ONE handoff, without waiting on unrelated agents or CI.
  - **Waiting on CI, a deploy or a running agent is not waiting on the maintainer.** Keep working
    or wait on it; write no handoff for it.
  - **In a `/loop`, a tick blocked on the maintainer** writes the handoff once, sets aside the
    blocked work, and does not re-ask on later ticks. If nothing else is left to do, stop the loop.
  - **Where:** one comment per issue or PR, headed `**Handoff** (<branch>)` and EDITED in place,
    never a new comment per question. Find it with
    `gh api --paginate repos/abustamam/portfolio-blog/issues/N/comments`, matching the body's
    first line exactly, and `PATCH` it by id. If there is none, create it. Never use
    `--edit-last`: agents post as the maintainer's account, so it edits the maintainer's own
    latest comment. A wave's handoff goes on its tracking issue, else on each PR. With no issue
    or PR, the handoff is the session's final message.
  - **The repo is PUBLIC.** Write repo-relative paths, branch names and public links only. No
    local paths, env values, tokens, or anything a visitor submitted through a form. If the
    blocker itself is sensitive, write "needs you: see the session" and put the detail in the
    final message.
  - **Then notify, once per new blocker:** a push notification when the handoff gains a question,
    never for an edit that adds none, never when it says "nothing". If the notification tool is
    missing or fails, say so in the final message and stop anyway.
  - **When the maintainer answers,** classify by the work the answer starts, not by its length.
    If it is a step or two ("merge it", "use option B" on a one-line change), reply in place. If
    it starts an implementation, they open a fresh session pointed at the handoff; that session
    first edits the handoff to record the decision.

  ```markdown
  **Handoff** (<branch>), updated <date>
  - **Needs you:** each decision, with options and a recommendation; or "nothing"
  - **State:** PR / branch, CI status
  - **Done:** what landed, with the real test counts or CI run link
  - **Next:** the one or two concrete steps after the decision
  - **Gotchas:** anything a fresh session would trip on
  ```

## Git workflow

Never push to `main`, and never edit or commit in the main checkout: parallel sessions sharing
one checkout corrupt each other's work. Every change gets its own worktree, created before the
first write (read-only work is exempt):

```bash
git fetch origin
git worktree add .claude/worktrees/<name> -b feat/<slug>-<issue> origin/main
cd .claude/worktrees/<name> && bun install
```

**Branch naming: `feat/<slug>-<issue>`, the number LAST, nothing after it.**
`feat/guide-toc-168`; two issues: `feat/term-partials-137-141`. The name is the claim
`bun run batch:issues` reads: a number in the middle, or `-168-wip` / `-168-v2`, claims NOTHING
and the issue is handed out again. A retry needs a different slug. Work with no issue has no
number, deliberately.

Then commit, `git push -u origin <branch>`, `gh pr create`. After the merge: remove the
worktree, delete the branch, and `git pull --ff-only` in the main checkout. This applies to
code, posts and config alike. Full rules: `docs/agents/worktrees-and-landing.md`.

## Stack and commands

Astro 5 static site with MDX and Tailwind 4, built with **Bun**, served by nginx from a
container. `services/` holds the intake services (their own `bun test` suites and setup docs:
`docs/ai-quiz-setup.md`, `docs/n8n-intake-setup.md`); `kits/` the downloadable kits.

- `bun run dev`: dev server on port 4321. A worktree needs its own: `bun run dev --port <P>`.
- `bun run build`, then `bun run check`: **`astro check` is the only thing that type-checks**;
  the build passes on type-broken code.
- `bun run test`: Playwright, against a build. `bun test <dir>`: one service, kit or `scripts`.
- `bun run verify`: the build, the link and brand checks, the typecheck, every `bun test` suite
  and Playwright, in one command. `.github/workflows/ci.yml` is the authority on what CI runs.
- `bun run batch:issues`: group `ready-for-agent` issues into file-disjoint waves; a plan, not
  an assignment. It reads the change set from a `## Files` (or `## Files Reference`) section.

**Tests that silently skip read green.** Report passed and skipped counts. No browser is
assumed on PATH: Playwright uses its own Chromium (`bunx playwright install chromium`).

A push to `main` deploys: `deploy.yml` builds the images, runs CI, and deploys only if CI
passed. **Never submit a form on `https://bustamam.tech`**: each one writes a row and sends an
alert.

## Agent skills

### Issue tracker

GitHub issues in `abustamam/portfolio-blog` via `gh`; see `docs/agents/issue-tracker.md`.

#### What earns an issue

An agent does not go looking for work. What it notices goes to one of three places, tested by
`git diff --name-only`:

- **Inside the files the PR touches:** fix it in the PR and name it in the body.
- **Outside the diff, and a visitor-visible bug, data loss or corruption, a security hole, or a
  dev-ex bug** (a defect in the repo's own tooling: a gate that reads green while skipping, a
  script that exits 0 having done nothing; label `bug`): one issue whose first line is
  `Found by an agent while working on #N`, labelled `needs-triage` plus a category. Never
  `ready-for-agent`; that label is the maintainer's.
- **Anything else:** one sentence in the PR body or the final message. No issue, no TODO file,
  no code comment pointing at a number.

Why: `docs/agents/issue-tracker.md`.

### Triage labels

Ten labels the pipeline reads: `needs-triage`, `needs-info`, `ready-for-agent`,
`ready-for-human`, `wontfix`, `tracking`, `bug`, `enhancement`, `migration` (run alone),
`priority` (run first; the maintainer's). **Name the consumer before adding another**
(`docs/agents/triage-labels.md`).

### Domain docs

No `CONTEXT.md` or `docs/adr/` yet; `docs/agents/domain.md` says what to read instead.

## Skill routing

When the request matches an available skill, invoke it via the Skill tool. One maintainer who
steers specs rather than writing code: review effort goes where it pays, and deferred debt is
not logged.

| To… | Use |
|---|---|
| Shape a feature or a post | brainstorming or `/grilling`, then **always `/spec`** → `ready-for-agent` issues whose file table names every path they change. |
| Triage the tracker | `/triage` |
| Plan a wave | `bun run batch:issues`, acted on per the `dispatching-issue-waves` project skill |
| Debug | superpowers' `systematic-debugging` |
| Open a PR | `gh pr create`. The agent stops there. |
| Review a PR | `/review-pr N` from the main session; gstack `/review` in the PR's worktree **as well** for a risk category (below). |
| Land | `gh pr checks N --watch` until `build-and-test` passes, then `gh pr merge N --squash`. Nothing on GitHub blocks a red merge here. |
| Verify a wave | `/qa-only` against `https://bustamam.tech`, once per wave, on the pages the wave changed. Read-only: never submit a form. A finding becomes an issue only per "What earns an issue". |
| See what shipped | `/retro` (gstack); `/session-retro` for what made a session harder than it needed to be. |
| Park debt | Don't. No TODO files; `plans/` is written only when the maintainer asks for an audit. |

### Pull requests

- **Title**: conventional-commit style, `fix(ai-guides): …`.
- **Body**: `Closes #N` whenever an issue exists; mandatory, or the next `batch:issues` hands
  the issue out again. Work asked for directly with no issue: `Asked for directly; no issue`.
- **A wave agent never merges its own PR.** Merging happens from the main session after
  `/review-pr`. After a wave lands, read the `Deploy` run for the last merge commit on `main`:
  that is what catches a cross-PR clash.
- **The repo deletes the remote branch on merge**; never `git push origin --delete`. Remove the
  worktree, then the local branch.

Why each of these: `docs/agents/worktrees-and-landing.md`.

### Which review

`/review-pr` runs two axes, Standards (`CODING_STANDARDS.md`) and Spec, against the PR's branch
on `origin`. Neither asks what a change does to a visitor's data or to the deploy, so for a
**risk category** run gstack `/review` in the PR's worktree as well, at any size:

- `nginx.conf`: redirects and headers on every response;
- a public write path: anything under `services/*/src/`, which accepts unauthenticated posts,
  stores names and contacts, and takes the Stripe webhook;
- a migration or schema change (`services/*/migrations/`, `services/*/schema.sql`);
- the n8n intake workflow and its business configs (`services/n8n-intake/workflows/`,
  `businesses/`), which mail customers and the owner;
- the deploy chain (`.github/workflows/`, any `Dockerfile`);
- a page change that makes a form post somewhere new. This one has no path.

`/review-pr` prints a hint when a changed path is on that list; a silent hint is not a clean
bill. gstack `/review` needs a real Codex pass, not a Claude-subagent fallback; record it as a
`**Risk review**` PR comment (`docs/agents/worktrees-and-landing.md`).

### Shaping and pipelines

A feature becomes issues and rides the same wave pipeline as a bug; `/spec` is the exit because
its file table (`## Files Reference`) is the change set `batch:issues` plans from. A `ready-for-agent` brief satisfies
superpowers' brainstorming gate. New work does not start with writing-plans or
subagent-driven-development. The specs and plans already under `docs/superpowers/` (the
de-slop and site-split sets of 2026-12-09 among them) are finished as written; `docs/plans/` and
`docs/superpowers/` take no new files after those.

```
file issues → /triage → ready-for-agent → batch:issues → worktree → debug → implement
                     │                                 → gh pr create → /review-pr → merge → /qa-only (per wave)
                     ├→ ready-for-human → /grilling → /spec → ready-for-agent
                     └→ needs-info → wait
idea → [brainstorming | /grilling] → /spec → ready-for-agent issues → (as above)
```

Find the root cause (`systematic-debugging`) before implementing: given "the heading shows the
wrong quote", an agent patches the heading; the cause is usually a line or two away.
