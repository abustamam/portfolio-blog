# Why agent dispatches name a model, and why sessions hand off

The rules in CLAUDE.md's "Sessions and agents cost tokens" were ported from tm-scheduler on
2026-12-09. Nothing in this file was measured in this repo. [ASSUMED] that the same shape holds
here, because the work is dispatched the same way; re-measure before tuning any number below.

## What tm-scheduler measured

From its Claude Code transcripts for 2026-09-28 and 09-29 on one machine (15 main sessions, 92
subagents, 3,812 API calls), with cost weighted by API price ratios:

- 77% of cost was subagents, and every dispatch ran on the main session's model because none
  named one.
- 64% of cost was on calls carrying more than 150k of context.
- Its most expensive sessions were wave dispatches: a wave agent is a whole issue (worktree,
  root cause, implementation, the full suite, a PR).
- A main session resumed more than an hour after its last call had lost its prompt cache and
  rebuilt its whole context; the median such call carried 151k.
- Its CLAUDE.md was 56,678 bytes and rode in every call of every session and every subagent.

The full method and tables are in that repo's `docs/agents/token-usage.md`.

## What follows from it here

| Rule | Mechanism |
|---|---|
| Implementation goes to `implementer` (Sonnet), searches to `explorer` (Haiku); the main session keeps specs, review and the merge decision | `.claude/agents/`; `scripts/agent-model-guard.ts` denies a dispatch that names neither a model nor a pinned agent |
| An implementer past 250k context may only commit, push and hand back; findings go to a fresh one | `scripts/implementer-context-guard.ts` |
| One wave or one issue per session, then a handoff | CLAUDE.md; the handoff is what a fresh session starts from |
| CLAUDE.md holds only what every session needs; the long version of a rule lives in `docs/agents/` | this directory |

Both guards fail open: malformed input, a missing transcript or a thrown error allows the call
and writes one line to stderr. They stop a dispatch that names nothing; they are not a sandbox.

## What has not been checked here

- That Sonnet implementers produce PRs that pass review at an acceptable rate on this repo's
  content-heavy issues (guides and cohort pages). If they do not, the cost of a second round is
  the number to compare against.
- The 250k cap. It is tm-scheduler's, chosen from its own subagent context distribution.
