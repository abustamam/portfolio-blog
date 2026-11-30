# Plan 003: A commit whose tests fail is not deployed

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat 7e6b956..HEAD -- .github/workflows/ci.yml .github/workflows/deploy.yml`
> If either file changed since this plan was written, compare the "Current
> state" excerpts against the live code before proceeding. A new *step* inside
> `ci.yml`'s job (for example `Check nginx redirects`, `Typecheck`) is expected
> from other plans and is fine. A change to either file's `on:` block or to the
> `deploy` job's `needs:` is a mismatch — treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none (edits `ci.yml`, which plans 001 and 006 also edit — run them one at a time)
- **Category**: dx
- **Planned at**: commit `7e6b956`, 2026-11-27

## Why this matters

Two workflows start on every push to `main` and know nothing about each
other: `CI` builds and tests, `Deploy` builds two images and deploys them to
production by SHA. `Deploy` usually finishes first. A commit that fails its
tests is therefore live before, and regardless of, the red CI run. That
includes the intake service, which stores people's contact details.

`main` also has no protection: on 2026-11-27 the GitHub API answered
`Branch not protected` (404) for the branch and `[]` for repository rulesets,
so nothing stops a direct push that never ran CI at all.

After this plan the `deploy` job waits for the full test job to pass on the
same commit, in the same workflow run. A separate, operator-only section
lists the repository setting that makes pull requests and a green CI run
mandatory for `main`.

## Current state

- `.github/workflows/ci.yml` — one job, `build-and-test` (install, build,
  link check, three `bun test` suites, Playwright). Lines 1-11 today:

  ```yaml
  name: CI

  on:
    push:
      branches: [main]
    pull_request:
      branches: [main]

  jobs:
    build-and-test:
      runs-on: ubuntu-latest
  ```

- `.github/workflows/deploy.yml` — three jobs: `build-and-push`,
  `build-and-push-quiz-intake`, `deploy`. Lines 1-7 today:

  ```yaml
  name: Deploy

  on:
    push:
      branches: [main]
    # Re-run a deploy by hand, e.g. after the server-side setup or to roll forward.
    workflow_dispatch:
  ```

  and the start of the `deploy` job, lines 126-131:

  ```yaml
    deploy:
      needs: [build-and-push, build-and-push-quiz-intake]
      # `workflow_dispatch` can run on any branch; only main deploys.
      if: github.ref == 'refs/heads/main'
      runs-on: ubuntu-latest
      timeout-minutes: 15
  ```

- The workflow has a `concurrency` block (lines 13-15) that cancels an older
  run when a newer push arrives. Keep it exactly as is.

- Both image-build jobs push `:latest` as well as `:<sha>`. The comment at
  `deploy.yml:43-44` records that nothing on the server pulls `:latest`; the
  `deploy` job deploys by SHA. So gating only the `deploy` job is enough to
  keep an untested commit off the server.

- Last measured CI duration on `main`: Playwright alone took 4.2 minutes
  (612 tests). The deploy will wait that long after this change.

## Design (decided — do not substitute another)

Make `ci.yml` callable from another workflow and call it from `deploy.yml`:

- `ci.yml` keeps running on pull requests, gains a `workflow_call` trigger,
  and **loses** its own `push: branches: [main]` trigger. Without that removal
  every push to `main` would run the whole suite twice.
- `deploy.yml` gains a job `ci` that calls `ci.yml`, and `deploy` adds `ci`
  to its `needs`.

Do not use a `workflow_run` trigger instead: in a `workflow_run` run,
`github.sha` is the tip of the default branch, not the commit that was
tested, and every `${{ github.sha }}` in `deploy.yml` would have to change.

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| YAML parses | `python3 -c "import yaml; [yaml.safe_load(open(f)) for f in ('.github/workflows/ci.yml', '.github/workflows/deploy.yml')]; print('valid')"` | `valid` |
| Workflow lint (only if installed) | `actionlint .github/workflows/ci.yml .github/workflows/deploy.yml` | no output, exit 0 |

Workflows cannot be executed locally. The real proof is the pull request's
own checks and the first `Deploy` run after merge; both are listed under
"Operator checks after merge".

## Scope

**In scope** (the only files you should modify):
- `.github/workflows/ci.yml` — the `on:` block only
- `.github/workflows/deploy.yml` — add one job, change one `needs:` line, update one comment

**Out of scope** (do NOT touch, even though they look related):
- The steps inside `ci.yml`'s `build-and-test` job.
- The two image-build jobs, the `concurrency` block, the ssh step and the
  public `build-info.json` check in `deploy.yml`.
- Pinning action versions, `bun-version: latest`, adding `permissions:` —
  real issues, separate work.
- **Repository settings** (branch protection, rulesets). You must not change
  them with `gh api` or any other tool. They are the owner's to set; see
  "Operator-only" below.

## Git workflow

This repository never commits to `main` and gives every change its own worktree:

```bash
git fetch origin
git worktree add .claude/worktrees/gate-deploy-on-ci -b ci/gate-deploy-on-ci origin/main
cd .claude/worktrees/gate-deploy-on-ci
```

- Commit style is conventional commits, as in `git log`:
  `fix(copy): use American spelling across src, with a spelling guard (#126) (#151)`.
  Suggested message: `ci(deploy): deploy only after the test job passes on the same commit`.
- Do NOT push or open a PR unless the operator instructed it.

## Steps

### Step 1: Make `ci.yml` callable, and stop its own run on `main`

Replace the `on:` block at the top of `.github/workflows/ci.yml` (lines 3-7)
with:

```yaml
on:
  pull_request:
    branches: [main]
  # Called by deploy.yml on every push to main, so the deploy job can wait
  # for these tests. Not triggered by `push` here: that would run them twice.
  workflow_call:
```

Change nothing below the `on:` block.

**Verify**: `sed -n '1,12p' .github/workflows/ci.yml` → shows `pull_request:`
and `workflow_call:` under `on:`, and no `push:` line.

**Verify**: `grep -c "^  push:" .github/workflows/ci.yml` → `0`.

### Step 2: Call it from `deploy.yml` and make `deploy` wait

In `.github/workflows/deploy.yml`, add this job as the **first** entry under
`jobs:` (directly above `build-and-push:`), indented two spaces like the
other jobs:

```yaml
  # The full test job from ci.yml, on this commit. `deploy` needs it, so a
  # commit that fails its tests is built but never deployed.
  ci:
    uses: ./.github/workflows/ci.yml

```

Then change the `needs:` line of the `deploy` job from:

```yaml
    needs: [build-and-push, build-and-push-quiz-intake]
```

to:

```yaml
    needs: [ci, build-and-push, build-and-push-quiz-intake]
```

Finally, in the comment block above the `deploy` job, find the sentence
`Deploy both images this run just pushed, by SHA, and fail the run unless they come up healthy and report this commit.`
(it wraps across two comment lines) and add this sentence as a new comment
line directly after it:
`# It waits for the ci job, so only a commit that passed its tests is deployed.`
Keep every other comment line unchanged.

**Verify**: `grep -n -A1 "^  ci:" .github/workflows/deploy.yml` → the line
after `ci:` is `    uses: ./.github/workflows/ci.yml`.

**Verify**: `grep -n "needs:" .github/workflows/deploy.yml` → exactly one
line, `needs: [ci, build-and-push, build-and-push-quiz-intake]`.

**Verify**: the YAML command from "Commands you will need" prints `valid`.

**Verify**: `git diff --stat` → two files changed,
`.github/workflows/ci.yml` and `.github/workflows/deploy.yml`.

## Test plan

There is no unit test for a workflow file. The checks are structural (the
greps above) plus two observations a human makes once:

1. On the pull request for this change, the `CI / build-and-test` check still
   runs (it comes from the `pull_request` trigger) and passes.
2. After merge, the `Deploy` run for the merge commit shows four jobs —
   `ci / build-and-test`, `build-and-push`, `build-and-push-quiz-intake`,
   `deploy` — and `deploy` starts only after `ci / build-and-test` is green.
   No separate `CI` run appears for the push to `main`.

Record in your report that these two observations are **not verified by you**
unless the operator asked you to open the PR and watch it.

## Done criteria

Machine-checkable. ALL must hold:

- [ ] `grep -c "^  push:" .github/workflows/ci.yml` prints `0`
- [ ] `grep -c "^  workflow_call:" .github/workflows/ci.yml` prints `1`
- [ ] `grep -c "uses: ./.github/workflows/ci.yml" .github/workflows/deploy.yml` prints `1`
- [ ] `grep -c "needs: \[ci, build-and-push, build-and-push-quiz-intake\]" .github/workflows/deploy.yml` prints `1`
- [ ] both workflow files parse as YAML
- [ ] `git status --short` lists only the two workflow files (and `plans/README.md`)
- [ ] `plans/README.md` status row updated

## STOP conditions

Stop and report back (do not improvise) if:

- The `on:` block of either file, or the `deploy` job's `needs:` line, does
  not match the excerpts in "Current state".
- `ci.yml` has gained a job that needs secrets or write permissions (a called
  workflow gets the caller's token permissions; this plan assumes the job only
  needs to read the repository).
- You find yourself wanting to change repository settings, or to edit any
  step of the test job or the deploy job.

## Operator-only: require pull requests and a green check on `main`

The executor must not do this. It changes a repository setting.

In GitHub: **Settings → Rules → Rulesets → New branch ruleset**, target the
default branch, enforcement Active, and enable:

- Restrict deletions
- Block force pushes
- Require a pull request before merging (0 required approvals is fine for a
  single maintainer)
- Require status checks to pass → add the check named `build-and-test`

The check name comes from the job id in `ci.yml`. Add it only after a pull
request has run at least once with this plan merged, so GitHub offers the
name in its list. Once this is on, a direct `git push` to `main` is rejected.

## Operator checks after merge

- The first `Deploy` run after merging shows the `ci / build-and-test` job
  and `deploy` waiting on it.
- To see the gate work: a commit that breaks a test, pushed to a branch and
  merged, should end with `deploy` skipped and the `Deploy` run red. (Only do
  this deliberately; the ruleset above would normally stop such a merge.)

## Maintenance notes

- Deploys now take as long as the test job (about five to six minutes on the
  last run) instead of only the image builds. `workflow_dispatch` re-deploys
  also re-run the tests.
- Images for a failing commit are still pushed to the registry with `:latest`
  and `:<sha>`. That is harmless only while nothing pulls `:latest`
  (`deploy.yml:43-44`). If anything ever does, make the two build jobs
  `needs: ci` as well.
- New jobs added to `ci.yml` are picked up by the gate automatically. A
  separate new workflow is not; add it to `deploy`'s `needs` the same way.
- Deferred on purpose: the server-side health check after a deploy only
  proves the database answers `select 1`. A deeper smoke test belongs with
  tests for the service's entry point.
