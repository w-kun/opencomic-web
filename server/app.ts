import { lstat, mkdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import Fastify from 'fastify';
import staticFiles from '@fastify/static';
import { getSecret, registerAuth } from './auth.js';
import { coverJpeg, Images } from './images.js';
import { type Folder, HttpError, Library, strictlyInside } from './library.js';
import { type Kind, Store } from './store.js';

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
  progress?: { page: number; offset: number };
}
export interface FolderView {
  card: Card;
  crumbs: { id: string; name: string }[];
  looseImages: { index: number; name: string }[];
  targets: BookView['targets'];
  items: Card[];
  recent: Card[];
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
  const card = (folder: Folder, favorites: Set<string>, kind: Kind = 'book'): Card => ({
    ...brief(folder), children: folder.children.length, pages: folder.pages.length,
    revision: revisions.get(folder.id) ?? 0,
    favorite: favorites.has(folder.id + ':' + kind), progress: store.progress(folder.id),
  });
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
  app.get<{ Params: { id: string } }>('/api/folders/:id', async ({ params }): Promise<FolderView> => {
    const folder = library.get(params.id);
    const favorites = favoriteSet();
    const home = !folder.parent;
    return {
      card: card(folder, favorites, 'folder'), crumbs: library.ancestors(folder).map(brief),
      looseImages: folder.children.length ? folder.pages.map((file, index) => ({ index, name: path.basename(file) })) : [],
      targets: folder.pages.length ? coverTargets(folder) : [],
      items: folder.children.map(id => { const child = library.get(id); return card(child, favorites, child.children.length ? 'folder' : 'book'); }),
      recent: home ? store.recent().flatMap(({ id }) => {
        const item = library.folders.get(id);
        return item?.pages.length ? [card(item, favorites)] : [];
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
      card: card(book, favoriteSet()), parent: parent.id,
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
    const mode = request.query.mode === 'thumb' ? 'thumbs' : request.query.mode === 'lite' ? 'pages' : 'original';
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

  if (options.web) {
    await app.register(staticFiles, { root: options.web });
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
