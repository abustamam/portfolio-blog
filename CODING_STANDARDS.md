# Coding standards

Read during review, not during implementation: `/review-pr` hands this file to its Standards
axis. It is deliberately short. A rule belongs here only if a reviewer can check a diff against
it and no script already does; where this file says nothing, the review falls back to the
code-review skill's smell baseline.

Started on 2026-12-09 with rules this repo already follows. Add one when a review misses
something a written rule would have caught (`/session-retro`).

## Prose

- **American spelling** in everything a visitor reads, including text quoted from an issue that
  was written in British spelling (neighbor, personalization, color).

## Tests

- A page change comes with a Playwright spec under `tests/`, or an edit to the one that already
  covers the page. A service change comes with a `bun test` case beside the service.
- A test that can skip must fail under `CI`. The log-kit parity test is the model: it skips
  locally when `pwsh` is missing and fails in CI.
- No test, script or QA pass submits a form to production. The forms write a row and send an
  alert (`docs/ai-quiz-setup.md`).

## Forms and services

- Every `<form>` declares `method="post"`, so a submit without its script never puts a name or
  contact in the URL (`tests/forms-method.spec.ts`, plan 002).
- The intake services accept JSON posts only (plan 004). A new route keeps that rule.
- Text a visitor typed never reaches an alert or a log line unescaped or with its newlines.

## Docs

- A claim in a setup or plan document is tagged MEASURED or ASSUMED, with the date, and says
  what was not measured. `plans/README.md` and `docs/n8n-intake-setup.md` are the model.

## Agent workflow scripts

- `scripts/lib/issue-batching.ts`, `scripts/batch-issues.ts` and the two `*-guard.ts` hooks are
  ported from tm-scheduler and keep its formatting (tabs, double quotes) so a later sync is a
  readable diff. Do not reformat them. A change to their behaviour comes with a `bun test
  scripts` case that fails without it.
