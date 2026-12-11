import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import cookie from '@fastify/cookie';
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance, FastifyRequest } from 'fastify';

const cookieName = 'opencomic_session';
const lifetime = 30 * 24 * 60 * 60;
const publicPaths = new Set(['/api/auth/login', '/api/auth/me', '/api/health']);
const hash = (value: string) => createHash('sha256').update(value).digest();
const equal = (left: string, right: string) => timingSafeEqual(hash(left), hash(right));

export async function getSecret(config: string, value?: string) {
  if (value) return value;
  const file = path.join(config, 'session.secret');
  try { await writeFile(file, randomBytes(48).toString('hex'), { flag: 'wx', mode: 0o600 }); }
  catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error; }
  return (await readFile(file, 'utf8')).trim();
}

export async function registerAuth(app: FastifyInstance, user: string, password: string, secret: string, secure: boolean) {
  await app.register(cookie, { secret });
  await app.register(rateLimit, { global: false });
  const credentials = hash(JSON.stringify([user, password])).toString('hex');
  const authenticated = (request: FastifyRequest) => {
    const value = request.cookies[cookieName];
    if (!value) return false;
    const session = request.unsignCookie(value);
    if (!session.valid || !session.value) return false;
    const [expires, fingerprint] = session.value.split('.');
    return Number(expires) > Date.now() && expires !== '' && !!fingerprint && equal(fingerprint, credentials);
  };
  const cookieOptions = (request: FastifyRequest) => ({
    path: '/', httpOnly: true, sameSite: 'lax' as const, secure: secure || request.protocol === 'https',
  });

  app.addHook('onRequest', async (request, reply) => {
    const route = request.routeOptions.url ?? request.url.split('?')[0];
    if (!route.startsWith('/api/') && !request.url.startsWith('/api/')) return;
    if (publicPaths.has(route)) return;
    if (!authenticated(request)) return reply.header('Cache-Control', 'no-store').code(401).send({ error: 'Sign in required' });
  });
  app.addHook('onSend', async (request, reply, payload) => {
    if (request.url.startsWith('/api/') && !reply.hasHeader('Cache-Control')) reply.header('Cache-Control', 'no-store');
    return payload;
  });
  app.get('/api/health', async () => ({ ok: true }));
  app.get('/api/auth/me', async request => ({ user: authenticated(request) ? user : null }));
  app.post<{ Body: { user: string; password: string } }>('/api/auth/login', {
    config: { rateLimit: { max: 8, timeWindow: '1 minute' } },
    schema: { body: {
      type: 'object', required: ['user', 'password'], additionalProperties: false,
      properties: { user: { type: 'string', maxLength: 256 }, password: { type: 'string', maxLength: 4096 } },
    } },
  }, async (request, reply) => {
    const candidate = hash(JSON.stringify([request.body.user, request.body.password])).toString('hex');
    if (!equal(candidate, credentials)) return reply.code(401).send({ error: 'Invalid credentials' });
    reply.setCookie(cookieName, `${Date.now() + lifetime * 1000}.${credentials}`, {
      ...cookieOptions(request), signed: true, maxAge: lifetime,
    });
    return { user };
  });
  app.post('/api/auth/logout', async (request, reply) => {
    reply.clearCookie(cookieName, cookieOptions(request));
    return { ok: true };
  });
}
