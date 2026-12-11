import { readFile } from 'node:fs/promises';

export async function readPassword(env: NodeJS.ProcessEnv): Promise<string> {
  if (!env.AUTH_PASSWORD_FILE) return env.AUTH_PASSWORD ?? 'opencomic';
  return (await readFile(env.AUTH_PASSWORD_FILE, 'utf8')).replace(/[\r\n]+$/, '');
}
