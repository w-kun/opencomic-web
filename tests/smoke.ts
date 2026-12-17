import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import type { FolderView } from '../server/app.js';
import { credentials, fixture, waitForScan } from './fixture.js';

const data = await fixture();
// Import the compiled server, with the same SPA path as npm start.
const compiled = new URL('../dist/server/app.js', import.meta.url).href;
try {
  const { createApp } = await import(compiled) as typeof import('../server/app.js');
  const app = await createApp({ ...data, ...credentials, web: path.resolve('web/dist') });
  let base = '';
  try {
    base = await app.listen({ host: '127.0.0.1', port: 0 });
    const request = (url: string, init?: RequestInit) => fetch(base + url, init);
    assert.deepEqual(await (await request('/api/health')).json(), { ok: true });
    const spa = await request('/', { headers: { accept: 'text/html' } });
    assert.equal(spa.status, 200);
    const html = await spa.text();
    const assets = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)];
    assert.ok(assets.length >= 2);
    for (const [, asset] of assets) {
      const compressed = await request(asset, { headers: { 'Accept-Encoding': 'gzip' } });
      const plain = await request(asset, { headers: { 'Accept-Encoding': 'identity' } });
      assert.equal(compressed.headers.get('content-encoding'), 'gzip');
      assert.match(compressed.headers.get('cache-control') ?? '', /immutable/);
      assert.match(compressed.headers.get('vary') ?? '', /accept-encoding/i);
      assert.equal(plain.headers.get('content-encoding'), null);
      assert.ok((await compressed.text()) === (await plain.text()));
      console.log(asset, plain.headers.get('content-length'), '->', compressed.headers.get('content-length'));
    }
    assert.doesNotMatch(spa.headers.get('cache-control') ?? '', /immutable/);
    assert.equal((await (await request('/manifest.json')).json()).display, 'standalone');

    const login = await request('/api/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(credentials),
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie')?.split(';')[0];
    assert.ok(cookie);
    const headers = { cookie };
    await waitForScan(async () => (await request('/api/scan/status', { headers })).json());
    let folder = 'root';
    const names = ['Collection', 'Language', 'Series', 'Book 2'];
    for (const name of names) {
      const response = await request('/api/folders/' + folder, { headers });
      assert.equal(response.status, 200);
      const { items } = await response.json() as FolderView;
      const item = items.find(card => card.name === name);
      assert.ok(item, name);
      folder = item.id;
    }
    const pages = '/api/books/' + folder + '/pages/';
    for (const url of ['/api/thumb/' + folder, pages + '1?mode=lite']) {
      const response = await request(url, { headers });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('content-type'), 'image/webp');
      assert.equal((await sharp(Buffer.from(await response.arrayBuffer())).metadata()).format, 'webp');
    }
    const cover = await request(pages + '1/cover', {
      method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetId: folder }),
    });
    assert.equal(cover.status, 200);
    assert.equal((await sharp(await readFile(data.book + '.tbn')).metadata()).format, 'jpeg');
    for (const [file, bytes] of data.files) assert.deepEqual(await readFile(file), bytes);
    console.log('Production HTTP smoke passed: SPA and JS asset, health, login, four nested levels, thumbnail, lite page, and atomic cover.');
  } finally {
    await app.close();
    if (base) await assert.rejects(fetch(base + '/api/health'));
    console.log('Production server closed.');
  }
} finally {
  await data.cleanup();
  console.log('Temporary fixture removed.');
}
