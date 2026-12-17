import assert from 'node:assert/strict';
import { lstat, mkdir, readFile, readdir, symlink, unlink, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import sharp from 'sharp';
import { gunzipSync } from 'node:zlib';
import { createApp, type BookView, type FolderView } from '../server/app.js';
import { credentials, fixture, waitForScan } from './fixture.js';

async function setup(context: TestContext) {
  const data = await fixture();
  const servers: Awaited<ReturnType<typeof createApp>>[] = [];
  context.after(async () => {
    try { for (const server of servers.reverse()) await server.close(); }
    finally { await data.cleanup(); }
  });
  const app = await createApp({ ...data, ...credentials, trustProxy: true });
  servers.push(app);
  const login = await app.inject({ method: 'POST', url: '/api/auth/login', payload: credentials });
  assert.equal(login.statusCode, 200, login.body);
  const cookie = String(login.headers['set-cookie']).split(';')[0];
  const headers = { cookie };
  const get = (url: string) => app.inject({ url: '/api' + url, headers });
  const folder = async (id: string) => (await get('/folders/' + id)).json<FolderView>();
  await waitForScan(async () => (await get('/scan/status')).json());
  const root = await folder('root');
  const collection = await folder(root.items[0].id);
  const language = await folder(collection.items[0].id);
  const series = await folder(language.items[0].id);
  const book = series.items[0];
  return { data, app, login, headers, get, folder, root, series, book, servers };
}

test('four-level scan filters irrelevant files, keeps mixed folders and naturally sorts pages and siblings', async context => {
  const { app, data, headers, get, folder, root, series, book } = await setup(context);
  assert.deepEqual(root.items.map(card => card.name), ['Collection']);
  assert.deepEqual(series.items.map(card => card.name), ['Book 2', 'Book 10']);
  assert.equal(series.card.pages, 1);
  assert.equal(book.pages, 3);
  assert.equal((await folder(book.id)).crumbs.length, 5);
  const url = '/books/' + book.id;
  const view = (await get(url)).json<BookView>();
  assert.equal(view.next?.name, 'Book 10');
  assert.deepEqual(view.targets.map(target => target.name), ['Book 2', 'Series', 'Language', 'Collection']);
  for (const [index, bytes] of [data.webp, data.jpeg, data.png].entries()) {
    assert.deepEqual((await get(url + '/pages/' + index)).rawPayload, bytes);
  }
  await writeFile(path.join(data.book, '3.png'), data.png);
  assert.equal((await app.inject({ method: 'POST', url: '/api/scan', headers })).statusCode, 202);
  await waitForScan(async () => (await get('/scan/status')).json());
  assert.equal((await folder(book.id)).card.pages, 4);
});

test('mixed folders expose natural loose-image indexes, thumbnails, cover targets and original downloads', async context => {
  const { app, data, headers, get, root, folder, series, book } = await setup(context);
  await writeFile(path.join(data.series, '10.png'), data.png);
  await writeFile(path.join(data.series, '2.jpg'), data.jpeg);
  await app.inject({ method: 'POST', url: '/api/scan', headers });
  await waitForScan(async () => (await get('/scan/status')).json());
  const mixed = await folder(series.card.id);
  assert.deepEqual(mixed.looseImages, [
    { index: 0, name: '2.jpg' }, { index: 1, name: '10.png' }, { index: 2, name: 'direct.png' },
  ]);
  assert.deepEqual(mixed.targets.map(target => target.name), ['Series', 'Language', 'Collection']);
  assert.deepEqual((await folder(book.id)).looseImages, []);
  assert.deepEqual(root.looseImages, []);
  const url = '/books/' + series.card.id + '/pages/0';
  assert.equal((await app.inject('/api' + url + '?mode=thumb')).statusCode, 401);
  const thumb = await get(url + '?mode=thumb');
  assert.equal(thumb.headers['content-type'], 'image/webp');
  assert.equal((await sharp(thumb.rawPayload).metadata()).width, 420);
  assert.match(String(thumb.headers['cache-control']), /private/);
  const download = await get(url + '?download=1&mode=thumb');
  assert.equal(download.headers['content-disposition'], "attachment; filename*=UTF-8''2.jpg");
  assert.deepEqual(download.rawPayload, data.jpeg);
  const targetId = mixed.targets[0].id;
  const set = await app.inject({ method: 'POST', url: '/api' + url + '/cover', headers, payload: { targetId } });
  assert.equal(set.statusCode, 200, set.body);
  assert.equal((await folder(series.card.id)).card.revision, set.json().revision);
  assert.equal((await sharp(await readFile(data.series + '.tbn')).metadata()).format, 'jpeg');
  assert.deepEqual(await readFile(path.join(data.series, '2.jpg')), data.jpeg);
});

test('authentication protects API and images, sets a signed persistent cookie and rate limits login', async context => {
  const { app, login, headers, book } = await setup(context);
  for (const url of ['/api/folders/root', '/api/thumb/' + book.id, '/api/books/' + book.id + '/pages/0',
    '/api/scan/status', '/api/unknown']) {
    assert.equal((await app.inject(url)).statusCode, 401, url);
  }
  assert.equal((await app.inject('/api/health')).statusCode, 200);
  assert.deepEqual((await app.inject('/api/auth/me')).json(), { user: null });
  const cookie = String(login.headers['set-cookie']);
  assert.match(cookie, /Max-Age=2592000/i);
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Lax/i);
  assert.doesNotMatch(cookie, /; Secure/i);
  const secure = await app.inject({
    method: 'POST', url: '/api/auth/login', payload: credentials, headers: { 'x-forwarded-proto': 'https' },
  });
  assert.match(String(secure.headers['set-cookie']), /; Secure/i);
  const me = await app.inject({ url: '/api/auth/me', headers });
  assert.deepEqual(me.json(), { user: credentials.user });
  assert.equal((await app.inject({ url: '/api/folders/root', headers: { cookie: headers.cookie + 'x' } })).statusCode, 401);
  const logout = await app.inject({ method: 'POST', url: '/api/auth/logout', headers });
  assert.match(String(logout.headers['set-cookie']), /opencomic_session=;/i);
  const wrong = { method: 'POST' as const, url: '/api/auth/login', payload: { ...credentials, password: 'wrong' } };
  assert.equal((await app.inject(wrong)).statusCode, 401);
  const attempts = [];
  for (let index = 0; index < 8; index++) attempts.push((await app.inject(wrong)).statusCode);
  assert.ok(attempts.includes(429));
});

test('thumbnails prefer a magic-byte sidecar, then fall back to the recursive first page', async context => {
  const { app, data, get, headers, book, root } = await setup(context);
  const url = '/thumb/' + book.id;
  const thumb = await get(url);
  assert.equal(thumb.statusCode, 200, thumb.body);
  assert.equal(thumb.headers['content-type'], 'image/webp');
  assert.equal((await sharp(thumb.rawPayload).metadata()).width, 420);
  const red = (await sharp(thumb.rawPayload).stats()).dominant;
  assert.ok(red.r > red.g);
  const conditional = await app.inject({ url: '/api' + url, headers: { ...headers, 'if-none-match': String(thumb.headers.etag) } });
  assert.equal(conditional.statusCode, 304);
  assert.match(String(thumb.headers['cache-control']), /private/);
  await unlink(data.book + '.tbn');
  const fallback = await get(url);
  assert.notEqual(fallback.headers.etag, thumb.headers.etag);
  const green = (await sharp(fallback.rawPayload).stats()).dominant;
  assert.ok(green.g > green.r);
  assert.equal((await get('/thumb/' + root.items[0].id)).statusCode, 200);
});

test('the original page is byte-for-byte intact and lite is capped to 1600 pixels', async context => {
  const { data, get, book } = await setup(context);
  const url = '/books/' + book.id + '/pages/1';
  const original = await get(url);
  assert.equal(original.headers['content-type'], 'image/jpeg');
  assert.deepEqual(original.rawPayload, data.jpeg);
  const lite = await get(url + '?mode=lite');
  assert.equal(lite.headers['content-type'], 'image/webp');
  assert.equal((await sharp(lite.rawPayload).metadata()).width, 1600);
  assert.notEqual(original.headers.etag, lite.headers.etag);
  assert.equal((await readdir(path.join(data.config, 'cache', 'pages'))).filter(name => name.endsWith('.webp')).length, 1);
  assert.equal((await get('/books/' + book.id + '/pages/3')).statusCode, 404);
});

test('BMP pages stream as BMP and can be converted through the lite pipeline', async context => {
  const { app, data, get, headers, book } = await setup(context);
  // One fully padded 24-bit blue pixel in a standard BMP bitmap.
  const bmp = Buffer.alloc(58);
  bmp.write('BM');
  bmp.writeUInt32LE(bmp.length, 2);
  bmp.writeUInt32LE(54, 10);
  bmp.writeUInt32LE(40, 14);
  bmp.writeUInt32LE(1, 18);
  bmp.writeUInt32LE(1, 22);
  bmp.writeUInt16LE(1, 26);
  bmp.writeUInt16LE(24, 28);
  bmp.writeUInt32LE(4, 34);
  bmp[54] = 255;
  await writeFile(path.join(data.book, '20.BMP'), bmp);
  await app.inject({ method: 'POST', url: '/api/scan', headers });
  await waitForScan(async () => (await get('/scan/status')).json());
  const url = '/books/' + book.id + '/pages/3';
  const original = await get(url);
  assert.equal(original.headers['content-type'], 'image/bmp');
  assert.deepEqual(original.rawPayload, bmp);
  const lite = await get(url + '?mode=lite');
  assert.equal(lite.headers['content-type'], 'image/webp');
  const blue = (await sharp(lite.rawPayload).stats()).dominant;
  assert.ok(blue.b > blue.r);
});

test('book and ancestor writes replace only their JPEG sidecars and reject unsafe destinations', async context => {
  const { app, data, headers, get, root, series, book } = await setup(context);
  const url = '/api/books/' + book.id + '/pages/1/cover';
  const set = (targetId: string, extra = {}) => app.inject({ method: 'POST', url, headers, payload: { targetId, ...extra } });
  const old = await get('/thumb/' + book.id);
  for (const [id, sidecar] of [[book.id, data.book], [series.card.id, data.series]]) {
    const result = await set(id);
    assert.equal(result.statusCode, 200, result.body);
    const cover = await readFile(sidecar + '.tbn');
    assert.equal((await sharp(cover).metadata()).format, 'jpeg');
    assert.equal((await sharp(cover).metadata()).width, 1200);
  }
  assert.notEqual((await get('/thumb/' + book.id)).headers.etag, old.headers.etag);
  assert.ok((await get('/folders/' + series.card.id)).json<FolderView>().card.revision > 0);
  for (const target of [root.card.id, '../outside', 'Book 2.jpg', series.items[1].id]) {
    assert.equal((await set(target)).statusCode, 400);
  }
  assert.equal((await set(book.id, { path: 'another.jpg' })).statusCode, 400);
  await unlink(data.series + '.tbn');
  const outside = path.join(data.base, 'outside');
  await mkdir(outside);
  await symlink(outside, data.series + '.tbn', 'junction');
  assert.equal((await set(series.card.id)).statusCode, 403);
  assert.ok((await lstat(data.series + '.tbn')).isSymbolicLink());
  assert.deepEqual(await readdir(outside), []);
  for (const [image, bytes] of data.files) assert.deepEqual(await readFile(image), bytes, image);
  assert.ok((await readdir(data.series)).every(name => !name.startsWith('.opencomic-cover-')));
});

test('progress and separate book and folder favorites persist across restart', async context => {
  const { app, data, headers, series, book, servers } = await setup(context);
  const put = (url: string, payload: object) => app.inject({ method: 'PUT', url: '/api' + url, headers, payload });
  assert.equal((await put('/books/' + book.id + '/progress', { page: 1, offset: .35 })).statusCode, 200);
  assert.equal((await put('/books/' + book.id + '/progress', { page: 3, offset: 0 })).statusCode, 400);
  assert.equal((await put('/favorites/' + book.id, { enabled: true, kind: 'book' })).statusCode, 200);
  assert.equal((await put('/favorites/' + series.card.id, { enabled: true, kind: 'folder' })).statusCode, 200);
  await app.close();
  servers.pop();
  const reopened = await createApp({ ...data, ...credentials });
  servers.push(reopened);
  await waitForScan(async () => (await reopened.inject({ url: '/api/scan/status', headers })).json());
  const home = (await reopened.inject({ url: '/api/folders/root', headers })).json<FolderView>();
  assert.equal(home.recent[0].progress?.page, 1);
  assert.equal(home.recent[0].progress?.offset, .35);
  assert.deepEqual(home.favorites.map(item => item.kind).sort(), ['book', 'folder']);
  assert.equal((await reopened.inject({ method: 'PUT', url: '/api/favorites/' + book.id, headers,
    payload: { enabled: false, kind: 'book' } })).statusCode, 200);
  assert.equal((await reopened.inject({ url: '/api/folders/root', headers })).json<FolderView>().favorites.length, 1);
});

test('configuration pointing into the library is rejected before any write', async context => {
  const data = await fixture();
  context.after(data.cleanup);
  await assert.rejects(createApp({ ...data, ...credentials, config: path.join(data.comics, 'config') }), /outside COMICS_DIR/);
  assert.ok(!(await readdir(data.comics)).includes('config'));
});

test('scan propagates only directory mtimes, including through cached ancestors', async context => {
  const { app, headers, data, get, folder, series } = await setup(context);
  const scan = async () => {
    await app.inject({ method: 'POST', url: '/api/scan', headers });
    await waitForScan(async () => (await get('/scan/status')).json());
  };
  const base = 1_600_000_000;
  const touch = (file: string, seconds: number) => utimes(file, base, base + seconds);
  await touch(path.join(data.book, '2.jpg'), 100);
  await touch(data.book, 30);
  await touch(data.otherBook, 10);
  await touch(data.series, 20);
  await touch(path.dirname(data.series), 0);
  await touch(path.join(data.comics, 'Collection'), 0);
  await scan();
  const view = await folder(series.card.id);
  assert.deepEqual(view.items.map(item => item.mtimeMs), [(base + 30) * 1000, (base + 10) * 1000]);
  assert.equal((await folder('root')).items[0].mtimeMs, (base + 30) * 1000);
  await touch(data.book, 0);
  await scan();
  assert.equal((await folder('root')).items[0].mtimeMs, (base + 20) * 1000);
});

test('subtree totals include loose pages once and reflect read state and resume immediately', async context => {
  const { app, headers, folder, root, series, book } = await setup(context);
  assert.equal(root.items[0].totalPages, 5);
  assert.equal(book.depth, 4);
  assert.ok(root.items[0].mtimeMs >= book.mtimeMs && book.mtimeMs > 0);
  const mark = (id: string, read: boolean, recursive = true) => app.inject({
    method: 'POST', url: '/api/folders/' + id + '/read-state', headers, payload: { read, recursive },
  });
  assert.equal((await mark(book.id, true)).json().count, 1);
  const home = await folder('root');
  assert.equal(home.items[0].readPages, 3);
  assert.ok(home.items[0].lastReadAt > 0);
  assert.deepEqual(home.recent, []);
  assert.equal((await folder(series.card.id)).resume, undefined);
  assert.equal(home.items[0].completed, false);
  assert.equal((await mark(series.card.id, true)).json().count, 3);
  assert.equal((await folder('root')).card.completed, true);
  await app.inject({ method: 'DELETE', url: '/api/books/' + book.id + '/progress', headers });
  assert.equal((await folder('root')).card.readPages, 2);
  await mark(series.card.id, false, false);
  assert.equal((await folder('root')).card.readPages, 1);
  await mark(series.card.id, false);
  assert.equal((await folder('root')).resume, undefined);
});

test('delete only the intended regular sidecar and invalidate cover', async context => {
  const { app, data, headers, get, book } = await setup(context);
  const remove = (id: string) => app.inject({ method: 'DELETE', url: '/api/folders/' + id + '/cover', headers });
  const old = await get('/thumb/' + book.id);
  assert.equal((await remove('root')).statusCode, 400);
  assert.equal((await remove('unknown')).statusCode, 404);
  assert.equal((await remove(book.id)).statusCode, 200);
  await assert.rejects(lstat(data.book + '.tbn'), { code: 'ENOENT' });
  assert.notEqual((await get('/thumb/' + book.id)).headers.etag, old.headers.etag);
  await symlink(data.otherBook, data.book + '.tbn', 'junction');
  assert.equal((await remove(book.id)).statusCode, 403);
  for (const [image, bytes] of data.files) assert.deepEqual(await readFile(image), bytes);
});

test('prefs persist, merge partial updates and inherit in path order', async context => {
  const { app, data, headers, get, series, book, servers } = await setup(context);
  const { resolveSettings } = await import('../server/prefs.js');
  const put = (payload: object) => app.inject({ method: 'PUT', url: '/api/prefs', headers, payload });
  assert.deepEqual((await get('/prefs')).json(), {});
  assert.equal((await put({ global: { preload: 11 } })).statusCode, 400);
  assert.equal((await put({ overrides: { bad: {} } })).statusCode, 400);
  await put({ global: { theme: 'dark' }, overrides: { [series.card.id]: { gap: '30', open: 'gallery' } } });
  const prefs = (await put({ overrides: { [book.id]: { gap: '0' } } })).json();
  assert.equal(resolveSettings(prefs, book.crumbs).gap, '0');
  assert.equal(resolveSettings(prefs, book.crumbs).open, 'gallery');
  await put({ overrides: { [book.id]: null } });
  await app.close();
  servers.pop();
  const reopened = await createApp({ ...data, ...credentials });
  servers.push(reopened);
  const saved = (await reopened.inject({ url: '/api/prefs', headers })).json();
  assert.equal(saved.global.theme, 'dark');
  assert.equal(resolveSettings(saved, book.crumbs).gap, '30');
});

test('HD and lite have independent cache keys and dimensions', async context => {
  const { data, get, book } = await setup(context);
  await sharp({ create: { width: 3000, height: 100, channels: 3, background: 'blue' } }).jpeg().toFile(path.join(data.book, '2.jpg'));
  const url = '/books/' + book.id + '/pages/1?mode=';
  for (const [mode, width] of [['hd',2400],['lite',1600]]) {
    assert.equal((await sharp((await get(url + mode)).rawPayload).metadata()).width, width);
  }
});

test('resume skips finished books but retains their progress and optional history', async context => {
  const { app, headers, folder, series, book } = await setup(context);
  const save = (id:string, page:number) => app.inject({ method:'PUT', headers,
    url:'/api/books/'+id+'/progress', payload:{page,offset:0} });
  await save(book.id,1);
  await save(series.items[1].id,0);
  await save(series.card.id,0);
  const home = await folder('root');
  assert.deepEqual(home.recent.map(c=>c.id),[book.id]);
  assert.deepEqual(home.recent[0].crumbs,book.crumbs);
  assert.equal((await folder(series.card.id)).resume?.id,book.id);
  await save(book.id,2);
  assert.equal((await folder(series.card.id)).resume,undefined);
  assert.equal((await folder('root')).card.completed,true);
  assert.equal((await folder('root?completed=1')).recent.length,3);
});

test('queued conversions skip disconnected clients and retain live coalesced requests', async () => {
  const { ConversionQueue } = await import('../server/images.js');
  const queue = new ConversionQueue(1);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const converted:string[] = [];
  let connected = true;
  const submit = (key:string, live = () => connected) => queue.run(key, live, async () => { converted.push(key); });
  const first = queue.run('busy',()=>true,()=>gate);
  const abandoned = submit('cancelled');
  const shared = submit('shared');
  const other = submit('shared',()=>true);
  connected = false;
  release();
  await Promise.all([first,abandoned,shared,other]);
  assert.deepEqual(converted,['shared']);
  await submit('cancelled',()=>true);
  assert.deepEqual(converted,['shared','cancelled']);
});

test('closed image responses do not start conversion or send a payload', async context => {
  const { data } = await setup(context);
  const { Images } = await import('../server/images.js');
  const images = new Images(data.config);
  const request = { raw:{aborted:false} } as import('fastify').FastifyRequest;
  for (const raw of [{destroyed:true}, {writableEnded:true}]) {
    const reply = { raw } as unknown as import('fastify').FastifyReply;
    assert.equal(await images.send(request, reply, path.join(data.book,'2.jpg'), 'thumbs'), undefined);
  }
  await images.close();
  await assert.rejects(lstat(path.join(data.config,'cache','thumbs')), {code:'ENOENT'});
});

test('large JSON negotiates gzip without changing private cache policy or image bytes', async context => {
  const { app, headers, series, book } = await setup(context);
  const request = (encoding: string, url = '/api/folders/' + series.card.id) =>
    app.inject({ url, headers: { ...headers, 'accept-encoding': encoding } });
  const response = await request('br, gzip');
  assert.equal(response.headers['content-encoding'], 'gzip');
  assert.equal(response.headers.vary, 'Accept-Encoding');
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.deepEqual(JSON.parse(gunzipSync(response.rawPayload).toString()), series);
  assert.equal((await request('gzip;q=0, *')).headers['content-encoding'], undefined);
  assert.equal((await request('gzip', '/api/thumb/' + book.id)).headers['content-encoding'], undefined);
});
