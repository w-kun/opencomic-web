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

export const folderUrl = (id: string) => '#/folder/' + id;
export const bookUrl = (id: string) => '#/book/' + id;
export const thumbUrl = (id: string, revision: number) => '/api/thumb/' + id + '?v=' + revision;
