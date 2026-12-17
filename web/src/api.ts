export async function api<T>(url: string, method = 'GET', body?: unknown, keepalive = false): Promise<T> {
  const response = await fetch('/api' + url, {
    method, keepalive,
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401 && url !== '/auth/login') window.dispatchEvent(new Event('session-ended'));
    throw new Error(data.error ?? '请求失败');
  }
  return data as T;
}

export { folderUrl, bookUrl } from './routes.js';
export const thumbUrl = (id: string, revision: number) => '/api/thumb/' + id + '?v=' + revision;
export const pageUrl = (id: string, index: number, mode?: string) =>
  '/api/books/' + id + '/pages/' + index + (mode ? '?mode=' + mode : '');

export let progressSaved = Promise.resolve();
export function saveProgress(id: string, snapshot: object) {
  progressSaved = progressSaved.then(() => api<void>('/books/' + id + '/progress', 'PUT', snapshot, true));
  const pending = progressSaved;
  progressSaved = pending.catch(() => {});
  return pending;
}
