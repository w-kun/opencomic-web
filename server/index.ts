import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const env = process.env;
const app = await createApp({
  comics: env.COMICS_DIR ?? './comics',
  config: env.CONFIG_DIR ?? './config',
  user: env.AUTH_USER ?? 'admin',
  password: env.AUTH_PASSWORD ?? 'opencomic',
  secret: env.SESSION_SECRET,
  trustProxy: env.TRUST_PROXY === 'true',
  cookieSecure: env.COOKIE_SECURE === 'true',
  web: path.join(fileURLToPath(new URL('../../', import.meta.url)), 'web', 'dist'),
  logger: true,
});
if (!env.AUTH_PASSWORD || env.AUTH_PASSWORD === 'opencomic') app.log.warn('Default AUTH_PASSWORD in use. Set AUTH_PASSWORD before exposing the service.');
await app.listen({ port: Number(env.PORT ?? 5080), host: '0.0.0.0' });
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void app.close().catch(error => { app.log.error(error); process.exitCode = 1; });
  });
}
