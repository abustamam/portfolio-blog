# Worktrees, branch naming and landing, in full

The long version of CLAUDE.md's "Git workflow" and "Pull requests". Ported from tm-scheduler on
2026-12-09; where a rule differs from that repo's, this file says why.

## Git worktree isolation (required)

Issues run in parallel. NEVER edit or commit in the main checkout (on `main` or a local branch):
parallel sessions sharing one checkout corrupt each other's work. Before any file edit or commit,
create a dedicated worktree from a fresh `origin/main`:

```bash
git fetch origin
git worktree add .claude/worktrees/<name> -b feat/<slug>-<issue> origin/main
cd .claude/worktrees/<name> && bun install
```

Exceptions: read-only tasks, or when the maintainer explicitly says to edit in place. The one
thing done in the main checkout is `git pull --ff-only` after a merge, so the next
`batch:issues` run and the next worktree start from what landed.

A worktree shares git history and nothing else, so it starts with no `node_modules`. `bun
install` there takes about two seconds from the warm cache. There is no bootstrap script and no
per-worktree database: nothing in this repo's tests needs one (tm-scheduler has both, for a
shared Postgres this repo does not have).

A dev server in a worktree needs its own port: `bun run dev --port <free port>`.

### Branch naming: the issue number goes LAST (required)

**`feat/<slug>-<issue>`.** `feat/guide-toc-168`, not `feat/168-guide-toc` and not
`feat/guide-toc`. One branch closing several issues appends both: `feat/term-partials-137-141`.
The `feat/` prefix is this repo's existing convention and is kept for every kind of change.

The name is not decoration: **it is the claim**. `bun run batch:issues` reads these numbers back
off `git worktree list` and off open PRs' `headRefName`, and holds a claimed issue out of the
plan. That is the only signal that exists during the window duplicate work actually happens in:
a worktree claim exists from the first edit, before anything is pushed.

Three rules, each with a failure behind it in tm-scheduler:

- **The number is a SUFFIX.** `extractIssueNumbersFromRef` reads from the end. Prefixing the
  number makes the branch claim NOTHING; it is not an error, the issue simply gets handed out
  again.
- **A thematic name claims nothing, and that is deliberate.** Work with no issue
  (`feat/port-agent-workflow`) has nothing to claim. Do not "fix" this by guessing a number from
  the slug: holding back an issue nobody is working is a worse failure than the one it prevents.
- **Nothing may follow the number.** Reading stops at the first trailing token that is not all
  digits, so `feat/guide-toc-168-wip`, `-168-v2` and `-168-retry` all claim NOTHING. A retry
  needs a different slug, not a suffix. The mirror case: `…-utf-8` would claim issue #8, so
  avoid ending a slug in a bare number that is not an issue.

`EnterWorktree` names the branch after the worktree and prepends `worktree-`, so
`git branch -m feat/<slug>-<issue>` right after creating one is the fastest way to comply.

## Pull requests

- **Title**: conventional-commit style, `fix(ai-guides): …`, as the history already reads.
- **Body**: `Closes #N` whenever an issue exists, and it is mandatory then: branches are deleted
  on merge (`delete_branch_on_merge` is true), so a merged PR without it leaves the issue open
  with no claim on it, and the next `batch:issues` hands it out again. Work the maintainer asked
  for directly in a session may have no issue; then the body says so in one line
  (`Asked for directly; no issue`) and the PR is the record.
- **A wave agent never merges its own PR.** Merging happens from the main session, after
  `/review-pr`.
- **Nothing on GitHub blocks a red merge.** `main` has no branch protection and no ruleset
  (MEASURED 2026-12-09: the protection endpoint answers 404 and the ruleset list is empty). The
  ruleset planned in `plans/003-gate-deploy-on-ci.md` is still the owner's to set. Until it is,
  the gate is the merger: `gh pr checks N --watch` must end with `build-and-test` passing before
  `gh pr merge N --squash`. `gh pr merge --auto` is what tm-scheduler uses, and it is the right
  mechanism once a required check exists; with none, there is nothing for it to wait for.
  What still protects production is `deploy.yml`: the deploy job needs `ci / build-and-test`, so
  a red merge reaches `main` but is not deployed.
- **Each merge deploys.** A push to `main` starts one `Deploy` run, and a newer push cancels an
  older run in progress. After landing a wave, read the run for the LAST merge commit, matched
  by `headSha` from the unfiltered `gh run list`; the `--commit` and `--branch` filters can omit
  a new run for a long time.
- **A risk-category PR carries a `**Risk review**` record.** tm-scheduler added it because a
  printed hint could be read and skipped, and nothing checked the review happened. The record is
  one PR comment, never a PR-body section, whose first line is exactly `**Risk review**`:

  ```markdown
  **Risk review**
  - gstack `/review`: ran in the PR's worktree (<branch>), <n> findings, <fixed / filed / none>
  - Codex: ran
  ```

  The Codex line is exactly one of `- Codex: ran` or `- Codex: fell back — <reason>`; any other
  wording reads as unreadable and is flagged. The main session posts it when the review
  finishes ("Landing the wave" step 1 in the dispatching skill), and on a re-run edits that
  comment in place rather than adding a second. `/review-pr` step 3 reads it and prints the
  result. It is a printed hint: the merge decision stays the maintainer's.
- **A PR that adds a migration carries a `## Prod check`** in its body: the read-only SQL to run
  after the maintainer applies the migration to the live database, and the result that means
  "as intended". An agent never applies a migration. The main session runs the check after the
  maintainer says it is applied and comments the result on the PR.
- **The remote branch is deleted on merge by the repo setting**, so nothing has to delete it and
  `git push origin --delete` is never the tool. `gh pr merge --delete-branch` adds only the
  LOCAL delete, which fails while the branch is checked out in a worktree (tm-scheduler saw it
  print a `fatal` after the merge had landed). So after the merge:
  `git worktree remove .claude/worktrees/<name>`, then `git branch -D <branch>`, then
  `git pull --ff-only` in the main checkout.
- **Verify a merge instead of reading `gh pr merge`'s output.** It prints its confirmation only
  to a TTY, so under an agent's tool call a successful squash-merge prints NOTHING, and its
  local-checkout step can print a `fatal` after the merge has already landed.
  `gh pr view N --json state,mergeCommit` says what happened.

## Verifying a wave on production

`/qa-only` once per wave against `https://bustamam.tech`, on the pages the wave changed. It is a
read: load, click, resize. **Never submit a form there.** The intake, waitlist, quiz, guide
notify and automation forms each write a row and send an alert to the owner
(`docs/ai-quiz-setup.md`). What a form does on submit is covered by the Playwright specs and
the service tests, which run against local builds. A finding becomes an issue only per
CLAUDE.md's "What earns an issue".
