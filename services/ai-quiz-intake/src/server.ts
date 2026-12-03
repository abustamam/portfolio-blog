import { SQL } from 'bun';
import { createHandler } from './app';
import { createInquiryForwarder } from './inquiry';
import { createTrackCounter, linkToTrack, parseTrackLinks } from './tracks';
import { createIntakeNotifier, createPaymentNotifier, createTelegramNotifier, createWaitlistNotifier } from './notify';

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required');
const sql = new SQL(url);

const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: chatId } = process.env;
const notify = token && chatId ? createTelegramNotifier({ token, chatId }) : undefined;
const notifyIntake = token && chatId ? createIntakeNotifier({ token, chatId }) : undefined;
const notifyWaitlist = token && chatId ? createWaitlistNotifier({ token, chatId }) : undefined;
const notifyPayment = token && chatId ? createPaymentNotifier({ token, chatId }) : undefined;
const { STRIPE_WEBHOOK_SECRET: stripeWebhookSecret, STRIPE_PAYMENT_LINK: stripePaymentLink } = process.env;
// STRIPE_TRACKS maps tracks to payment links (`everyday=plink_a,plink_b;connect=plink_c`).
// Set, it widens the webhook to every track link and names the track in the message.
const tracks = parseTrackLinks(process.env.STRIPE_TRACKS);
const trackLinks = Object.keys(tracks).length ? linkToTrack(tracks) : undefined;
const stripeApiKey = process.env.STRIPE_API_KEY;
const countTracks = stripeApiKey && trackLinks ? createTrackCounter({ apiKey: stripeApiKey, tracks }) : undefined;
console.log(
  JSON.stringify({
    msg: 'notifications',
    telegram: Boolean(notify),
    stripe: Boolean(stripeWebhookSecret),
    tracks: Object.keys(tracks),
    counts: Boolean(countTracks),
  }),
);

const handle = createHandler({
  notify,
  insert: async (row, userAgent) => {
    await sql`
      insert into responses (track, score, privacy_gap, weekly_task, name, contact, answers, user_agent)
      values (${row.track}, ${row.score}, ${row.privacyGap}, ${row.weeklyTask}, ${row.name}, ${row.contact},
              ${row.answers}::jsonb, ${userAgent})`;
  },
  notifyIntake,
  // Pass the arrays themselves: Bun SQL binds them as JSON. JSON.stringify(...) here would store a JSON *string*.
  insertIntake: async (row, userAgent) => {
    await sql`
      insert into cohort_intake (name, contact, weekly_task, time_taken, inputs, tools, work_restricts, track,
                                 private_concerns, recording_consent, extras, user_agent)
      values (${row.name}, ${row.contact}, ${row.weeklyTask}, ${row.timeTaken}, ${row.inputs}::jsonb,
              ${row.tools}::jsonb, ${row.workRestricts}, ${row.track}, ${row.privateConcerns},
              ${row.recordingConsent}, ${row.extras}::jsonb, ${userAgent})`;
  },
  notifyWaitlist,
  insertWaitlist: async (row, userAgent) => {
    // The cohort waitlist's insert names no `source`, so it keeps working on a
    // database the migration in docs/ai-quiz-setup.md (step 1d) has not reached.
    // A guides sign-up does name it, and fails with a 500 until then.
    if (row.source === null) {
      await sql`
        insert into cohort_waitlist (name, contact, note, user_agent)
        values (${row.name}, ${row.contact}, ${row.note}, ${userAgent})`;
      return;
    }
    await sql`
      insert into cohort_waitlist (name, contact, note, source, user_agent)
      values (${row.name}, ${row.contact}, ${row.note}, ${row.source}, ${userAgent})`;
  },
  stripeWebhookSecret: stripeWebhookSecret || undefined,
  stripePaymentLink: trackLinks ?? (stripePaymentLink || undefined),
  countTracks,
  notifyPayment,
  ping: async () => {
    await sql`select 1`;
  },
  limit: Number(process.env.RATE_LIMIT ?? 10),
  // Optional: /api/ai-quiz/whatsapp redirects to this chat. Unset = the path is a 404.
  whatsappNumber: process.env.WHATSAPP_NUMBER || undefined,
  // Optional: the ai-demo Worker's shared secret. Unset = /api/ai-quiz/demo answers 503.
  demoSecret: process.env.DEMO_FORWARD_SECRET || undefined,
  // Optional: where /api/ai-quiz/inquiry forwards, e.g. http://n8n-intake:5678/webhook/intake. Unset = that path answers 503.
  forwardInquiry: process.env.N8N_INTAKE_URL ? createInquiryForwarder({ url: process.env.N8N_INTAKE_URL }) : undefined,
});

const server = Bun.serve({ port: Number(process.env.PORT ?? 3000), fetch: handle });
console.log(JSON.stringify({ msg: 'listening', port: server.port }));
