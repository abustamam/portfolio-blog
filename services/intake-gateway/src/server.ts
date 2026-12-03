import { createHandler } from './app';

const upstreamUrl = process.env.GATEWAY_UPSTREAM_URL;
if (!upstreamUrl) throw new Error('GATEWAY_UPSTREAM_URL is required');
const allowedOrigins = (process.env.GATEWAY_ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
if (allowedOrigins.length === 0) throw new Error('GATEWAY_ALLOWED_ORIGINS is required (comma-separated origins)');
const source = process.env.GATEWAY_SOURCE || 'site';
if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(source)) throw new Error('GATEWAY_SOURCE must be kebab-case');

const num = (name: string, fallback: number) => {
  const v = process.env[name];
  if (v === undefined || v === '') return fallback;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${name} must be a positive number`);
  return n;
};

const handle = createHandler({
  upstreamUrl,
  allowedOrigins,
  source,
  ipHeader: process.env.GATEWAY_IP_HEADER || 'x-real-ip',
  maxBodyBytes: num('GATEWAY_MAX_BODY_BYTES', 16 * 1024),
  limit: num('GATEWAY_RATE_LIMIT', 5),
  windowMs: num('GATEWAY_RATE_WINDOW_MS', 60 * 60 * 1000),
  timeoutMs: num('GATEWAY_UPSTREAM_TIMEOUT_MS', 10_000),
});

const server = Bun.serve({ port: Number(process.env.PORT ?? 3000), fetch: handle });
console.log(JSON.stringify({ msg: 'listening', port: server.port, origins: allowedOrigins.length, source }));
