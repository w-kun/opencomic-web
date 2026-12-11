export const folderUrl = (id: string) => '#/folder/' + id;
export const bookUrl = (id: string, index?: number) => '#/book/' + id + (index === undefined ? '' : '?page=' + index);

export function parseRoute(hash: string) {
  const [pathname, query] = hash.split('?', 2);
  const match = /^#\/(folder|book)\/([\w-]+)$/.exec(pathname);
  if (!match) return { view: 'folder', id: 'root', page: undefined };
  const [, view, id] = match;
  const requested = new URLSearchParams(query).get('page');
  const index = Number(requested);
  const page = view === 'book' && requested !== null && /^\d+$/.test(requested) && Number.isSafeInteger(index) ? index : undefined;
  return { view, id, page };
}
