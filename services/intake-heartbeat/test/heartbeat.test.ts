import { describe, expect, test } from 'bun:test';
import { cleanReason, createWorker, localParts, tokenMatches, type Env } from '../src/worker';

const TOKEN = 'a'.repeat(40);

function setup(startIso: string) {
  const store = new Map<string, string>();
  const sent: string[] = [];
  let telegramOk = true;
  let clock = new Date(startIso);
  const fakeFetch = (async (url: string, init: RequestInit) => {
    expect(url).toBe('https://api.telegram.org/botBOT/sendMessage');
    const body = JSON.parse(String(init.body));
    expect(body.chat_id).toBe('42');
    expect(body.parse_mode).toBeUndefined();
    sent.push(body.text);
    return new Response('{}', { status: telegramOk ? 200 : 500 });
  }) as unknown as typeof fetch;
  const env: Env = {
    STATE: { get: async (k) => store.get(k) ?? null, put: async (k, v) => void store.set(k, v) },
    PING_TOKEN: TOKEN,
    TELEGRAM_BOT_TOKEN: 'BOT',
    TELEGRAM_CHAT_ID: '42',
    LABEL: 'Acme intake',
    TIME_ZONE: 'America/Los_Angeles',
    EXPECT_HOUR: '8',
    GRACE_HOURS: '1',
    MAX_FAILS_PER_HOUR: '3',
  };
  const w = createWorker({ fetch: fakeFetch, now: () => clock });
  return {
    env,
    sent,
    store,
    setTime: (iso: string) => void (clock = new Date(iso)),
    telegramDown: (down: boolean) => void (telegramOk = !down),
    req: (path: string, method = 'GET', body?: string) => w.fetch(new Request('https://hb.example' + path, { method, body }), env),
    cron: () => w.scheduled({}, env),
  };
}

describe('pings', () => {
  test('a good ping is stored and says ok', async () => {
    const t = setup('2026-12-03T16:00:30Z');
    const res = await t.req(`/ping/${TOKEN}`);
    expect(res.status).toBe(200);
    expect(t.store.get('last')).toBe('2026-12-03T16:00:30.000Z');
    expect(t.sent).toEqual([]);
  });

  test.each([
    ['wrong token', `/ping/${'b'.repeat(40)}`],
    ['token prefix', `/ping/${TOKEN.slice(0, 39)}`],
    ['no token', '/ping/'],
    ['other path', '/'],
  ])('%s is a 404 and stores nothing', async (_l, path) => {
    const t = setup('2026-12-03T16:00:00Z');
    expect((await t.req(path)).status).toBe(404);
    expect(t.store.size).toBe(0);
  });

  test('a short configured token never matches, even when given exactly', async () => {
    expect(tokenMatches('short', 'short')).toBe(false);
    expect(tokenMatches('', undefined)).toBe(false);
    expect(tokenMatches(TOKEN, TOKEN)).toBe(true);
  });
});

describe('failures', () => {
  test('a failure goes to Telegram as one plain line, with the label', async () => {
    const t = setup('2026-12-03T18:00:00Z');
    const res = await t.req(`/ping/${TOKEN}/fail`, 'POST', '[Acme] The owner mail\r\nfailed\u0007 to send.');
    expect(res.status).toBe(200);
    expect(t.sent).toEqual(['⚠️ Acme intake: [Acme] The owner mail failed to send.']);
  });

  test('a GET on the fail URL is not an alert', async () => {
    const t = setup('2026-12-03T18:00:00Z');
    expect((await t.req(`/ping/${TOKEN}/fail`)).status).toBe(404);
    expect(t.sent).toEqual([]);
  });

  test('a wrong token on the fail URL sends nothing', async () => {
    const t = setup('2026-12-03T18:00:00Z');
    expect((await t.req(`/ping/${'c'.repeat(40)}/fail`, 'POST', 'x')).status).toBe(404);
    expect(t.sent).toEqual([]);
  });

  test('a long reason is cut', () => {
    expect(cleanReason('x'.repeat(2000)).length).toBe(500);
    expect(cleanReason('  \n ')).toBe('no reason given');
  });

  test('past the hourly cap, one notice and then silence; the next hour sends again', async () => {
    const t = setup('2026-12-03T18:00:00Z');
    for (let i = 1; i <= 6; i++) await t.req(`/ping/${TOKEN}/fail`, 'POST', `fail ${i}`);
    expect(t.sent).toHaveLength(4);
    expect(t.sent[3]).toContain('more than 3 failures this hour');
    t.setTime('2026-12-03T19:01:00Z');
    await t.req(`/ping/${TOKEN}/fail`, 'POST', 'fail 7');
    expect(t.sent.at(-1)).toBe('⚠️ Acme intake: fail 7');
  });
});

describe('missed morning run', () => {
  // December: Los Angeles is UTC-8, so 08:00 local is 16:00Z and 09:00 is 17:00Z.
  test('before the grace hour, nothing is sent', async () => {
    const t = setup('2026-12-03T16:30:00Z');
    await t.cron();
    expect(t.sent).toEqual([]);
  });

  test("today's ping means no alert", async () => {
    const t = setup('2026-12-03T16:00:20Z');
    await t.req(`/ping/${TOKEN}`);
    t.setTime('2026-12-03T17:05:00Z');
    await t.cron();
    expect(t.sent).toEqual([]);
  });

  test("yesterday's ping is not today's: one alert, then quiet for the rest of the day", async () => {
    const t = setup('2026-12-02T16:00:20Z');
    await t.req(`/ping/${TOKEN}`);
    t.setTime('2026-12-03T17:05:00Z');
    await t.cron();
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]).toContain('🔴 Acme intake: no morning run reported by 9:00 (2026-12-03');
    expect(t.sent[0]).toContain('last ping 2026-12-02T16:00:20.000Z');
    t.setTime('2026-12-03T18:05:00Z');
    await t.cron();
    expect(t.sent).toHaveLength(1);
  });

  test('a late ping on a missed day says it came back, once', async () => {
    const t = setup('2026-12-03T17:05:00Z');
    await t.cron();
    expect(t.sent[0]).toContain('no ping on record');
    t.setTime('2026-12-03T17:30:00Z');
    await t.req(`/ping/${TOKEN}`);
    await t.req(`/ping/${TOKEN}`);
    expect(t.sent).toHaveLength(2);
    expect(t.sent[1]).toContain('reported in late');
  });

  test('when Telegram is down, the alert is retried next hour', async () => {
    const t = setup('2026-12-03T17:05:00Z');
    t.telegramDown(true);
    await t.cron();
    t.telegramDown(false);
    t.setTime('2026-12-03T18:05:00Z');
    await t.cron();
    expect(t.sent).toHaveLength(2);
    expect(t.store.get('missed')).toBe('2026-12-03');
  });

  test('the local day follows the time zone, including summer time', () => {
    // 07:30Z on Dec 3 is still Dec 2 in Los Angeles.
    expect(localParts(new Date('2026-12-03T07:30:00Z'), 'America/Los_Angeles')).toEqual({ day: '2026-12-02', hour: 23 });
    // July: UTC-7, so 16:00Z is 09:00 local.
    expect(localParts(new Date('2026-07-01T16:00:00Z'), 'America/Los_Angeles')).toEqual({ day: '2026-07-01', hour: 9 });
  });
});
