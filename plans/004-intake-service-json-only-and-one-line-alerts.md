# Plan 004: The intake service only accepts JSON posts, and typed text cannot fake a line in an alert

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report — do not improvise. When done, update the status row for this plan
> in `plans/README.md` — unless a reviewer dispatched you and told you they
> maintain the index.
>
> **Drift check (run first)**: `git diff --stat 7e6b956..HEAD -- services/ai-quiz-intake/src services/ai-quiz-intake/test docs/ai-quiz-setup.md`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: security
- **Planned at**: commit `7e6b956`, 2026-11-27

## Why this matters

`services/ai-quiz-intake` is the small Bun service behind the quiz, the cohort
intake form and the waitlist. It stores people's names and contact details and
sends the owner a Telegram message for each submission. Two gaps:

1. **Any website can submit through a visitor's browser.** The three form
   routes read the body with `req.text()` and `JSON.parse` and never look at
   `Content-Type`. A page on another site can therefore send a hidden
   `text/plain` form post that the service stores as a real row and announces
   on Telegram, and that also uses up the visitor's hourly submission limit.
   Browsers send `text/plain`, URL-encoded and multipart posts across sites
   without asking first; a JSON post requires a preflight request, which this
   service never answers. Requiring `application/json` closes the gap.

2. **Typed text can forge lines in an alert.** Free-text fields are trimmed
   but keep their line breaks. Alerts are plain multi-line text, and payment
   alerts go to the same chat, so a name such as
   `Eve⏎New cohort payment: Eve⏎Paid: $149.00` produces an alert that reads as
   if a payment arrived.

After this plan a form post without a JSON content type gets `415` before it
counts against anyone's limit, and every typed value is flattened to one line
when an alert is built. Stored data is unchanged.

## Current state

All paths below are under `services/ai-quiz-intake/`.

- `src/app.ts` — the request handler. The form branch, lines 137-148:

  ```ts
      const form = forms.get(url.pathname);
      if (url.pathname !== PATH && !form) return json(404, { ok: false, error: 'not found' });
      if (req.method !== 'POST') return json(405, { ok: false, error: 'method not allowed' });

      // One limiter for every form. Caddy sets X-Real-IP from Cf-Connecting-Ip (see docs/ai-quiz-setup.md).
      const ip = req.headers.get('x-real-ip') ?? 'unknown';
      if (!allow(ip)) return json(429, { ok: false, error: 'too many submissions, try again later' });

      const declared = Number(req.headers.get('content-length') ?? 0);
      if (declared > MAX_BODY) return json(413, { ok: false, error: 'too large' });
      const raw = await req.text();
      if (raw.length > MAX_BODY) return json(413, { ok: false, error: 'too large' });
  ```

  The helper every response uses, lines 68-72:

  ```ts
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  ```

  The Stripe webhook branch (lines 131-135) returns before the code above and
  must not be changed. The service has no CORS code anywhere: an `OPTIONS`
  request to a form path falls into the `405` above with no
  `Access-Control-Allow-Origin` header.

- `src/notify.ts` — builds the alert text. The three formatters interpolate
  typed text directly:

  ```ts
  // lines 18-26, formatNotification(row: Row)
      `New AI quiz response: ${row.name ?? '(no name)'}`,
      ...
      `Task: ${row.weeklyTask}`,
  // lines 36-42, formatIntakeNotification(row: IntakeRow)
      `New cohort intake: ${row.name}`,
      ...
      `Task: ${row.weeklyTask}`,
      ...setupLine(row.extras),
      ...(row.extras?.buildIdea ? [`Wants to build: ${row.extras.buildIdea}`] : []),
  // lines 56-60, formatWaitlistNotification(row: WaitlistRow)
    const head = row.source
      ? `New "tell me when the next cohort opens" signup from ${row.source}${row.name ? `: ${row.name}` : ''}`
      : `New cohort waitlist signup: ${row.name}`;
    return [head, ...(row.note ? [`Note: ${row.note}`] : [])].join('\n');
  ```

  `row.source` is checked against a strict pattern when parsed and needs no
  change. `notify.ts` imports `formatPaymentNotification` from `./stripe`.

- `src/stripe.ts:84-89` — the payment alert. The name comes from what the
  payer typed at checkout:

  ```ts
  export function formatPaymentNotification(p: Payment): string {
    const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: p.currency.toUpperCase() }).format(
      p.amount / 100,
    );
    return [`New cohort payment: ${p.name}`, `Paid: ${money}`, ...(p.track ? [`Track: ${p.track}`] : [])].join('\n');
  }
  ```

- The validators that only trim (leave them alone; stored text keeps its line
  breaks on purpose): `src/validate.ts:42-48`, `src/intake.ts:124-130`,
  `src/waitlist.ts:34-40`.

- The site's five submit scripts all send
  `headers: { 'Content-Type': 'application/json' }`
  (`src/pages/ai-quiz.astro:501,650`, `src/pages/ai-cohort/intake.astro:319`,
  `src/pages/ai-cohort/waitlist.astro:122`,
  `src/components/guides/NotifyForm.astro:89`), so real visitors are unaffected.

- Tests use `bun:test`. Three files build form posts through a local `post`
  helper that sends **no** content type, for example `test/app.test.ts:35-42`:

  ```ts
    const post = (body: unknown, ip = '1.2.3.4') =>
      handle(
        new Request(`http://x${PATH}`, {
          method: 'POST',
          headers: { 'x-real-ip': ip },
          body: typeof body === 'string' ? body : JSON.stringify(body),
        }),
      );
  ```

  A `Request` with a string body and no explicit header gets
  `text/plain;charset=UTF-8`, so these helpers will start receiving `415`
  until they send the JSON header. The same helper shape is in
  `test/intake.test.ts:71-78` and `test/waitlist.test.ts:22-29`, and a
  one-line version in `test/notify.test.ts:18-19`. Direct `new Request(...)`
  posts that also need the header because they expect `200` or `500`:
  `test/app.test.ts:128`, `test/intake.test.ts:222` and `:234`,
  `test/waitlist.test.ts:115`. Posts that expect `404` or `405` are answered
  before the new check and need no change.

- Exemplar for an exact-text alert test, `test/waitlist.test.ts:124-131`:

  ```ts
    test('names the person and their note, never the contact details', () => {
      const text = formatWaitlistNotification({ name: 'Test Person', contact: '+1 916 555 0100', note: 'Weeknights', source: null });
      expect(text).toBe('New cohort waitlist signup: Test Person\nNote: Weeknights');
  ```

- `docs/ai-quiz-setup.md` records the service's rules. Lines 32-34:

  ```markdown
  - The hidden `website` honeypot field gets a fake `ok` and nothing is stored.
  - Limits each IP to 10 submissions an hour (`RATE_LIMIT`), keyed on
    `X-Real-IP`, which Caddy sets from `Cf-Connecting-Ip`.
  ```

Decided behavior recorded in that doc — do not "fix" any of it: the honeypot
answers a fake `ok`; form alerts are sent without waiting and a failed alert
never fails the submission; the Stripe route answers `500` when its alert
fails so Stripe retries; `/tracks` and the Stripe route skip the rate limiter.

## Commands you will need

| Purpose | Command | Expected on success |
|---|---|---|
| Service tests | `bun test services/ai-quiz-intake` | `0 fail` |
| One file | `bun test services/ai-quiz-intake/test/app.test.ts` | `0 fail` |

The service has no `package.json` and needs no install; `bun` runs it directly.

## Scope

**In scope** (the only files you should modify):
- `services/ai-quiz-intake/src/app.ts`
- `services/ai-quiz-intake/src/text.ts` (create)
- `services/ai-quiz-intake/src/notify.ts`
- `services/ai-quiz-intake/src/stripe.ts` — `formatPaymentNotification` only
- `services/ai-quiz-intake/test/app.test.ts`
- `services/ai-quiz-intake/test/intake.test.ts`
- `services/ai-quiz-intake/test/waitlist.test.ts`
- `services/ai-quiz-intake/test/notify.test.ts`
- `services/ai-quiz-intake/test/stripe.test.ts` — add one test
- `docs/ai-quiz-setup.md` — add one bullet

**Out of scope** (do NOT touch, even though they look related):
- `validate.ts`, `intake.ts`, `waitlist.ts` — stored text keeps line breaks.
- The Stripe webhook branch in `app.ts` and `verifyStripeSignature`.
- `rateLimit.ts`, `tracks.ts`, `server.ts`, `funnel.ts`, `digest.ts`.
- An `Origin` allow-list. It needs to know every host the site is served
  from (production, previews, local dev) and would break the forms if wrong;
  the content-type rule already stops cross-site form posts.
- Any file under `src/` (the site). Its scripts already send JSON.

## Git workflow

This repository never commits to `main` and gives every change its own worktree:

```bash
git fetch origin
git worktree add .claude/worktrees/intake-json-only -b fix/intake-json-only origin/main
cd .claude/worktrees/intake-json-only
```

- Commit style is conventional commits, as in `git log`:
  `fix(copy): use American spelling across src, with a spelling guard (#126) (#151)`.
  Suggested message: `fix(ai-quiz-intake): accept only JSON form posts and keep typed text on one line in alerts`.
- Do NOT push or open a PR unless the operator instructed it.

## Steps

### Step 1: Record the baseline

**Verify**: `bun test services/ai-quiz-intake` → `0 fail`. Note the pass count
(`149 pass` at commit `7e6b956`, measured 2026-11-27).

### Step 2: Write the failing tests for the content-type rule

In `test/app.test.ts`, inside `describe('handler', ...)`, add:

```ts
  test('refuses a form post that is not JSON, before it counts against the rate limit', async () => {
    const { rows, handle } = setup(1);
    const send = (headers: Record<string, string>) =>
      handle(new Request(`http://x${PATH}`, { method: 'POST', headers: { 'x-real-ip': '7.7.7.7', ...headers }, body: JSON.stringify(valid) }));
    // What a plain HTML form on another site can send without a preflight.
    expect((await send({ 'content-type': 'text/plain' })).status).toBe(415);
    expect((await send({ 'content-type': 'application/x-www-form-urlencoded' })).status).toBe(415);
    // No explicit header: a string body defaults to text/plain.
    expect((await send({})).status).toBe(415);
    expect(rows).toHaveLength(0);
    // The limit is 1 and none of the refusals used it.
    expect((await send({ 'content-type': 'application/json; charset=utf-8' })).status).toBe(200);
    expect(rows).toHaveLength(1);
  });

  test('answers no CORS preflight, so another site cannot send JSON either', async () => {
    const { handle } = setup();
    const res = await handle(new Request(`http://x${PATH}`, { method: 'OPTIONS', headers: { origin: 'https://other.example' } }));
    expect(res.status).toBe(405);
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });
```

**Verify**: `bun test services/ai-quiz-intake/test/app.test.ts` → the first
new test **fails** (it receives `200`, not `415`); the preflight test passes
already. If the first new test passes now, it does not bite — STOP.

### Step 3: Require JSON in `app.ts`

Add this helper next to the `json` helper (after line 72):

```ts
/** True for `application/json`, with or without parameters such as a charset. */
const isJson = (contentType: string | null) => (contentType ?? '').split(';')[0].trim().toLowerCase() === 'application/json';
```

In `handle`, insert the check directly after the `405` line (line 139) and
**before** the rate-limiter lines:

```ts
    // The site's own fetch() always sends JSON. A page on another site can only make a
    // visitor's browser send text/plain, urlencoded or multipart without a preflight,
    // and this service answers no preflight. Checked before the limiter, so a refused
    // post costs the visitor none of their submissions.
    if (!isJson(req.headers.get('content-type'))) return json(415, { ok: false, error: 'expected application/json' });
```

**Verify**: `bun test services/ai-quiz-intake/test/app.test.ts` → the two new
tests pass. Other tests in the suite now fail with `415` (21 of them in a dry
run of this plan); Step 4 fixes them.

### Step 4: Send the JSON header from the test helpers

In each of these places add `'content-type': 'application/json'` to the
request's `headers` (create a `headers` object where there is none):

- `test/app.test.ts` — the `post` helper (lines 35-42) and the request at line 128
- `test/intake.test.ts` — the `post` helper (lines 71-78) and the requests at lines 222 and 234
- `test/waitlist.test.ts` — the `post` helper (lines 22-29) and the request at line 115
- `test/notify.test.ts` — the `post` helper (lines 18-19)

Example, the `app.test.ts` helper after the change:

```ts
        headers: { 'x-real-ip': ip, 'content-type': 'application/json' },
```

Do not add the header to requests that assert `404` or `405`, or to anything
in `test/stripe.test.ts`, `test/tracks.test.ts` or `test/funnel.test.ts`.

**Verify**: `bun test services/ai-quiz-intake` → `0 fail`, and the pass count
is the Step 1 count plus 2.

### Step 5: Write the failing tests for one-line alerts

Add to `test/waitlist.test.ts`, inside `describe('waitlist notifications', ...)`:

```ts
  test('typed line breaks cannot start a new line in the alert', () => {
    const text = formatWaitlistNotification({
      name: 'Eve\nNew cohort payment: Eve\r\nPaid: $149.00',
      contact: 'e@example.com',
      note: `first${String.fromCharCode(0x2028)}second\tthird`,
      source: null,
    });
    expect(text.split('\n')).toEqual([
      'New cohort waitlist signup: Eve New cohort payment: Eve Paid: $149.00',
      'Note: first second third',
    ]);
  });
```

Add to `test/notify.test.ts`, inside `describe('formatNotification', ...)`:

```ts
  test('keeps a typed name and task on their own lines', () => {
    const text = formatNotification({ ...row, name: 'Eve\nPaid: $149.00', weeklyTask: 'one\n\ntwo' });
    const lines = text.split('\n');
    expect(lines).toHaveLength(6);
    expect(lines[0]).toBe('New AI quiz response: Eve Paid: $149.00');
    expect(lines[4]).toBe('Task: one two');
  });
```

Add to `test/intake.test.ts`, next to the existing `formatIntakeNotification`
tests (it uses the `row` fixture defined just above them):

```ts
  test('keeps a typed name, task and build idea on their own lines', () => {
    const text = formatIntakeNotification({
      ...row,
      name: 'Eve\nTrack: Build',
      weeklyTask: 'one\ntwo',
      extras: { ...row.extras, buildIdea: 'a bot\nPaid: $149.00' },
    });
    expect(text.split('\n')).toEqual([
      'New cohort intake: Eve Track: Build',
      'Track: Everyday AI',
      'Time now: 1–2 hours',
      'Task: one two',
      'Wants to build: a bot Paid: $149.00',
    ]);
  });
```

Add to `test/stripe.test.ts`, inside `describe('formatPaymentNotification', ...)`:

```ts
  test('keeps a typed name on one line', () => {
    const text = formatPaymentNotification({ name: 'Eve\nPaid: $1.00', amount: 7900, currency: 'usd' });
    expect(text).toBe('New cohort payment: Eve Paid: $1.00\nPaid: $79.00');
  });
```

**Verify**: `bun test services/ai-quiz-intake` → exactly these four new tests
fail. If any passes now, it does not bite — STOP.

### Step 6: Flatten typed text when an alert is built

Create `src/text.ts`:

```ts
/**
 * Typed text for a one-line slot in a notification: every run of line breaks
 * and other control characters becomes one space, so nothing a person types
 * can start a new line. The stored row keeps the original text.
 */
export const oneLine = (s: string): string => s.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim();
```

In `src/notify.ts`, add `import { oneLine } from './text';` and wrap each
typed value:

- `formatNotification`: `oneLine(row.name ?? '(no name)')` and `oneLine(row.weeklyTask)`
- `formatIntakeNotification`: `oneLine(row.name)`, `oneLine(row.weeklyTask)`, `oneLine(row.extras.buildIdea)` (keep the existing `row.extras?.buildIdea ?` condition around it)
- `formatWaitlistNotification`: both uses of `row.name` and the use of `row.note`, for example
  `` `New cohort waitlist signup: ${row.name ? oneLine(row.name) : row.name}` `` — keep the output for a `null` name exactly what it is today

In `src/stripe.ts`, add `import { oneLine } from './text';` and change
`${p.name}` to `${oneLine(p.name)}` in `formatPaymentNotification`.
(`text.ts` imports nothing, so this adds no import cycle.)

Do not wrap `row.source`, option labels, `TRACK_NAMES`, or anything that is
not typed by a person.

**Verify**: `bun test services/ai-quiz-intake` → `0 fail`; pass count is the
Step 1 count plus 6 (`155 pass` in a dry run of this plan against `7e6b956`).

The `u` flag on the regular expression is required: `\p{Cc}` (control
characters), `\p{Zl}` (line separator) and `\p{Zp}` (paragraph separator) only
work with it. Do not rewrite the class with numeric character escapes.

### Step 7: Record the rule in the setup doc

In `docs/ai-quiz-setup.md`, add one bullet directly after the honeypot bullet
(line 32):

```markdown
- Form posts must be `Content-Type: application/json`; anything else gets a
  `415` before it counts against the rate limit. The site's pages always send
  JSON. A plain form on another site cannot, so it cannot submit through a
  visitor's browser.
```

**Verify**: `grep -n "415" docs/ai-quiz-setup.md` → one match, in the new bullet.

## Test plan

- `test/app.test.ts`: a non-JSON post is refused with `415`, stores nothing
  and does not use the rate limit; `application/json; charset=utf-8` is
  accepted; an `OPTIONS` request gets `405` with no CORS header.
- `test/waitlist.test.ts`, `test/notify.test.ts`, `test/intake.test.ts`,
  `test/stripe.test.ts`: a value containing `\n`, `\r\n`, a tab or U+2028
  produces an alert with exactly the expected lines.
- Pattern: the existing exact-text test at `test/waitlist.test.ts:124-131`.
- Proof they bite: Step 2 and Step 5 run the new tests before the fix.

## Done criteria

Machine-checkable. ALL must hold:

- [ ] `bun test services/ai-quiz-intake` reports `0 fail`, with 6 more passing tests than the Step 1 baseline
- [ ] `grep -c "expected application/json" services/ai-quiz-intake/src/app.ts` prints `1`
- [ ] `grep -c "oneLine(" services/ai-quiz-intake/src/notify.ts` prints `7` or more, and `grep -c "oneLine(" services/ai-quiz-intake/src/stripe.ts` prints `1`
- [ ] `git diff --stat -- services/ai-quiz-intake/src/validate.ts services/ai-quiz-intake/src/intake.ts services/ai-quiz-intake/src/waitlist.ts` prints nothing
- [ ] `git status --short` lists only in-scope files (and `plans/README.md`)
- [ ] `plans/README.md` status row updated

## STOP conditions

Stop and report back (do not improvise) if:

- `app.ts` lines 137-148 or the formatters in `notify.ts` do not match the
  excerpts in "Current state".
- A new test passes before its fix (Steps 2 and 5).
- After Step 4, a test fails for a reason other than a missing JSON header.
- You find a caller of the form routes that does not send
  `Content-Type: application/json` (search:
  `grep -rn "api/ai-quiz" src services --include='*.astro' --include='*.ts'`).
  Do not relax the rule; report the caller.
- `IntakeRow['extras']` turns out not to allow the spread used in the Step 5
  intake test. Adjust only the test fixture to a valid `IntakeRow`; if that is
  not obvious, stop.

## Maintenance notes

- A new form route added to `forms` in `app.ts` inherits the JSON rule
  automatically. A new field shown in an alert must go through `oneLine`.
- The site and the service deploy together and the pages already send JSON,
  so there is no ordering risk. Anything else that posts to the service (a
  script, a `curl` in a runbook) must now send `-H 'Content-Type: application/json'`.
- Deferred on purpose: an `Origin` allow-list (see "Out of scope"), and the
  rate limiter's own gaps, which are a separate piece of work.
- Reviewer: check that the `415` branch sits above the `allow(ip)` call, and
  that the Stripe branch is untouched.
