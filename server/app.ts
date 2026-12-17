import { defaults, mergeGlobal, validSettings, type Settings } from './prefs.js';
import { lstat, mkdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { gzip } from 'node:zlib';
import { promisify } from 'node:util';
import Fastify from 'fastify';
import staticFiles from '@fastify/static';
import { getSecret, registerAuth } from './auth.js';
import { coverJpeg, Images } from './images.js';
import { type Folder, HttpError, Library, strictlyInside } from './library.js';
import { type Kind, Store } from './store.js';

const compress = promisify(gzip);

export interface Options {
  comics: string;
  config: string;
  user: string;
  password: string;
  secret?: string;
  trustProxy?: boolean;
  cookieSecure?: boolean;
  web?: string;
  logger?: boolean;
}

export interface Card {
  id: string;
  name: string;
  pages: number;
  children: number;
  revision: number;
  favorite: boolean;
  crumbs: { id: string; name: string }[];
  depth: number;
  totalPages: number;
  mtimeMs: number;
  lastReadAt: number;
  readPages: number;
  completed: boolean;
  progress?: { page: number; offset: number };
}
export interface FolderView {
  card: Card;
  crumbs: { id: string; name: string }[];
  looseImages: { index: number; name: string }[];
  targets: BookView['targets'];
  items: Card[];
  recent: Card[];
  resume?: Card;
  favorites: { card: Card; kind: Kind }[];
}
export interface BookView {
  card: Card;
  parent: string;
  targets: { id: string; name: string }[];
  previous?: { id: string; name: string };
  next?: { id: string; name: string };
}

const resolveLocation = async (location: string): Promise<string> => {
  try { return await realpath(location); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT' || path.dirname(location) === location) throw error;
    return path.join(await resolveLocation(path.dirname(location)), path.basename(location));
  }
};

export async function createApp(options: Options) {
  const libraryRoot = await realpath(options.comics);
  const intendedConfig = await resolveLocation(path.resolve(options.config));
  if (!path.relative(libraryRoot, intendedConfig) || strictlyInside(libraryRoot, intendedConfig)) {
    throw new Error('CONFIG_DIR must be outside COMICS_DIR');
  }
  await mkdir(intendedConfig, { recursive: true });
  const config = await realpath(intendedConfig);
  if (!path.relative(libraryRoot, config) || strictlyInside(libraryRoot, config)) throw new Error('Unsafe CONFIG_DIR');
  // Existing mounts and links inside CONFIG_DIR must not redirect runtime writes into the library.
  for (const name of ['session.secret', 'library.db', 'library.db-wal', 'library.db-shm', 'cache', 'cache/thumbs', 'cache/pages']) {
    const target = path.join(config, name);
    if (await resolveLocation(target) !== target) throw new Error('Linked runtime data paths are unsupported');
    if (!name.startsWith('cache')) {
      const info = await lstat(target).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (info && (!info.isFile() || info.nlink !== 1)) throw new Error('Unsafe runtime data file');
    }
  }

  const app = Fastify({ trustProxy: options.trustProxy, logger: options.logger, bodyLimit: 32 * 1024 });
  app.addHook('onSend', async (request, reply, payload) => {
    if (!request.url.startsWith('/api/') || typeof payload !== 'string' ||
        !String(reply.getHeader('content-type')).startsWith('application/json') ||
        reply.hasHeader('content-encoding') || Buffer.byteLength(payload) < 512) return payload;
    reply.header('Vary', 'Accept-Encoding');
    const encodings = request.headers['accept-encoding']?.toLowerCase().split(',').map(value => value.trim()) ?? [];
    const match = encodings.find(value => /^gzip\s*(;|$)/.test(value)) ?? encodings.find(value => value.startsWith('*'));
    if (!match || /;\s*q\s*=\s*0(?:\.0*)?\s*$/.test(match)) return payload;
    const body = await compress(payload, { level: 4 });
    reply.header('Content-Encoding', 'gzip');
    return body;
  });
  await registerAuth(app, options.user, options.password, await getSecret(config, options.secret), !!options.cookieSecure);
  const store = new Store(path.join(config, 'library.db'));
  const images = new Images(config);
  const library = new Library(libraryRoot);
  const revisions = new Map<string, number>();
  let revision = Date.now();
  app.addHook('onClose', async () => { await library.scanTask; await images.close(); store.close(); });
  app.setErrorHandler((error, request, reply) => {
    const issue = error as { statusCode?: number; message: string };
    const status = issue.statusCode ?? 500;
    if (status >= 500 && status !== 503) request.log.error(error);
    return reply.code(status).send({ error: status >= 500 && status !== 503 ? 'Internal server error' : issue.message });
  });

  const brief = ({ id, name }: Folder) => ({ id, name });
  const coverTargets = (folder: Folder) => library.ancestors(folder)
    .filter(ancestor => ancestor.parent !== null).reverse().map(brief);
  function snapshot() {
    const progress = store.recent();
    const byId = new Map(progress.map(row => [row.id, row]));
    const sums = new Map<string, { readPages: number; lastReadAt: number; latest?: Folder }>();
    for (const row of progress) {
      const book = library.folders.get(row.id);
      if (!book?.pages.length) continue;
      row.page = Math.min(row.page, book.pages.length - 1);
      for (const ancestor of library.ancestors(book)) {
        const sum = sums.get(ancestor.id) ?? { readPages: 0, lastReadAt: row.updated, latest: undefined };
        if (row.page + 1 < book.pages.length) sum.latest ??= book;
        sum.readPages += row.page + 1;
        sums.set(ancestor.id, sum);
      }
    }
    const card = (folder: Folder, favorites: Set<string>, kind: Kind = 'book'): Card => {
      const sum = sums.get(folder.id);
      const readPages = sum?.readPages ?? 0;
      return {
        ...brief(folder), children: folder.children.length, pages: folder.pages.length,
        depth: folder.depth, totalPages: folder.totalPages, mtimeMs: folder.mtimeMs,
        crumbs: library.ancestors(folder).map(brief), readPages, lastReadAt: sum?.lastReadAt ?? 0,
        completed: readPages > 0 && readPages === folder.totalPages,
        revision: revisions.get(folder.id) ?? 0,
        favorite: favorites.has(folder.id + ':' + kind), progress: byId.get(folder.id),
      };
    };
    return { card, sums, progress };
  }
  const favoriteSet = () => new Set(store.favorites().map(({ id, kind }) => id + ':' + kind));
  const bookFor = (id: string) => {
    const book = library.get(id);
    if (!book.pages.length) throw new HttpError(404, 'Book has no pages');
    return book;
  };
  const pageFor = (book: Folder, index: string) => {
    const page = parseIndex(index, book.pages.length);
    return library.safeFile(book.pages[page]);
  };

  app.get('/api/scan/status', async () => library.status);
  app.post('/api/scan', async (_request, reply) => { library.scan(); return reply.code(202).send(library.status); });
  app.get<{ Params: { id: string }; Querystring: { completed?: string } }>('/api/folders/:id', async ({ params, query }): Promise<FolderView> => {
    const folder = library.get(params.id);
    const favorites = favoriteSet();
    const { card, sums, progress } = snapshot();
    const latest = sums.get(folder.id)?.latest;
    const home = !folder.parent;
    return {
      card: card(folder, favorites, 'folder'), crumbs: library.ancestors(folder).map(brief),
      looseImages: folder.children.length ? folder.pages.map((file, index) => ({ index, name: path.basename(file) })) : [],
      targets: folder.pages.length ? coverTargets(folder) : [],
      items: folder.children.map(id => { const child = library.get(id); return card(child, favorites, child.children.length ? 'folder' : 'book'); }),
      resume: latest && card(latest, favorites),
      recent: home ? progress.flatMap(({ id, page }) => {
        const item = library.folders.get(id);
        return item?.pages.length && (query.completed === '1' || page + 1 < item.pages.length) ? [card(item, favorites)] : [];
      }) : [],
      favorites: home ? store.favorites().flatMap(({ id, kind }) => {
        const item = library.folders.get(id);
        return item ? [{ card: card(item, favorites, kind), kind }] : [];
      }) : [],
    };
  });
  app.get<{ Params: { id: string } }>('/api/books/:id', async ({ params }): Promise<BookView> => {
    const book = bookFor(params.id);
    const parent = book.parent ? library.get(book.parent) : book;
    const siblings = parent.children.map(id => library.get(id)).filter(folder => folder.pages.length);
    const index = siblings.indexOf(book);
    return {
      card: snapshot().card(book, favoriteSet()), parent: parent.id,
      targets: coverTargets(book),
      previous: index > 0 ? brief(siblings[index - 1]) : undefined,
      next: index >= 0 && siblings[index + 1] ? brief(siblings[index + 1]) : undefined,
    };
  });
  app.get<{ Params: { id: string } }>('/api/thumb/:id', async (request, reply) => {
    const folder = library.get(request.params.id);
    return images.send(request, reply, await library.cover(folder), 'thumbs', revisions.get(folder.id));
  });
  app.get<{ Params: { id: string; index: string }; Querystring: { mode?: string; download?: string } }>('/api/books/:id/pages/:index', async (request, reply) => {
    const file = await pageFor(bookFor(request.params.id), request.params.index);
    if (request.query.download === '1') {
      const encoded = encodeURIComponent(path.basename(file)).replace(/['()*]/g, char => '%' + char.charCodeAt(0).toString(16));
      reply.header('Content-Disposition', "attachment; filename*=UTF-8''" + encoded);
      return images.send(request, reply, file, 'original');
    }
    const mode = request.query.mode === 'thumb' ? 'thumbs' : request.query.mode === 'lite' ? 'pages' : request.query.mode === 'hd' ? 'hd' : 'original';
    return images.send(request, reply, file, mode);
  });
  app.post<{ Params: { id: string; index: string }; Body: { targetId: string } }>('/api/books/:id/pages/:index/cover', async request => {
    if (typeof request.body?.targetId !== 'string' || Object.keys(request.body).length !== 1) throw new HttpError(400, 'Invalid cover target');
    const book = bookFor(request.params.id);
    await library.writeCover(book, parseIndex(request.params.index, book.pages.length), request.body.targetId, coverJpeg);
    revisions.set(request.body.targetId, ++revision);
    return { revision };
  });
  app.put<{ Params: { id: string }; Body: { page: number; offset: number } }>('/api/books/:id/progress', async request => {
    const book = bookFor(request.params.id);
    const { page, offset } = request.body ?? {};
    if (!Number.isInteger(page) || page < 0 || page >= book.pages.length
      || !Number.isFinite(offset) || offset < 0 || offset > 1) throw new HttpError(400, 'Invalid progress');
    store.save(book.id, page, offset);
    return { ok: true };
  });
  app.put<{ Params: { id: string }; Body: { kind: Kind; enabled: boolean } }>('/api/favorites/:id', async request => {
    const folder = library.get(request.params.id);
    const { kind, enabled } = request.body ?? {};
    if ((kind !== 'folder' && kind !== 'book') || typeof enabled !== 'boolean' || (kind === 'book' && !folder.pages.length)) {
      throw new HttpError(400, 'Invalid favorite');
    }
    store.favorite(folder.id, kind, enabled);
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>('/api/folders/:id/cover', async request => {
    if (request.body !== undefined || Object.keys(request.query as object).length) throw new HttpError(400, 'Unexpected cover path');
    const folder = library.get(request.params.id);
    await library.deleteCover(folder);
    revisions.set(folder.id, ++revision);
    return { revision };
  });
  app.delete<{ Params: { id: string } }>('/api/books/:id/progress', async request => {
    store.mark([bookFor(request.params.id)], false);
    return { ok: true };
  });
  app.post<{ Params: { id: string }; Body: { read: boolean; recursive?: boolean } }>('/api/folders/:id/read-state', async request => {
    const { read, recursive = true } = request.body ?? {};
    if (typeof read !== 'boolean' || typeof recursive !== 'boolean') throw new HttpError(400, 'Invalid read state');
    const books: Folder[] = [];
    function collect(folder: Folder) {
      if (folder.pages.length) books.push(folder);
      if (recursive) for (const id of folder.children) collect(library.get(id));
    }
    collect(library.get(request.params.id));
    store.mark(books, read);
    return { count: books.length };
  });
  app.get('/api/prefs', async () => store.prefs() ?? {});
  app.put<{ Body: { global?: Partial<Settings>; overrides?: Record<string, Partial<Settings> | null> } }>(
    '/api/prefs', { bodyLimit: 1024 * 1024 }, async request => {
      const { global = {}, overrides = {} } = request.body ?? {};
      if (!request.body || typeof request.body !== 'object' || Array.isArray(request.body)
        || Object.keys(request.body).some(k => !['global','overrides'].includes(k))
        || !validSettings(global) || !overrides || typeof overrides !== 'object' || Array.isArray(overrides))
        throw new HttpError(400, 'Invalid preferences');
      const prefs = store.prefs() ?? { global: { ...defaults }, overrides: {} };
      prefs.global = mergeGlobal(prefs.global, global);
      for (const [id, patch] of Object.entries(overrides)) {
        if (!/^[a-zA-Z0-9_-]{43}$/.test(id) || (patch !== null && !validSettings(patch)))
          throw new HttpError(400, 'Invalid override');
        if (patch === null) delete prefs.overrides[id];
        else prefs.overrides[id] = { ...prefs.overrides[id], ...patch };
      }
      store.setPrefs(prefs);
      return prefs;
    });

  if (options.web) {
    await app.register(staticFiles, {
      root: options.web,
      preCompressed: true,
      setHeaders(reply, file) {
        if (/[\\/]assets[\\/][^\\/]+-[\w-]{8,}\.(js|css)(\.gz)?$/.test(file)) {
          reply.header('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    });
    app.setNotFoundHandler((request, reply) => {
      if (request.method === 'GET' && !request.url.startsWith('/api/') && request.headers.accept?.includes('text/html')) {
        return reply.sendFile('index.html', { maxAge: 0 });
      }
      return reply.code(404).send({ error: 'Not found' });
    });
  }
  library.scan();
  return app;
}

function parseIndex(index: string, length: number) {
  if (!/^\d+$/.test(index) || Number(index) >= length) throw new HttpError(404, 'Page not found');
  return Number(index);
}
