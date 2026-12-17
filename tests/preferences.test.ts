import Database from 'better-sqlite3';
import { Store } from '../server/store.js';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { createApp } from '../server/app.js';
import { readPassword } from '../server/password.js';
import { bookUrl, parseRoute } from '../web/src/routes.js';
import { credentials, fixture } from './fixture.js';

const punctuation = "!@#$%^&*()_+-=[]{}|;:'\",.<>?/";

test('password authentication accepts punctuation verbatim', async () => {
  const data = await fixture();
  try {
    const app = await createApp({ ...data, user: credentials.user, password: punctuation });
    try {
      const login = (password: string) => app.inject({ method: 'POST', url: '/api/auth/login',
        payload: { user: credentials.user, password } });
      assert.equal((await login(punctuation)).statusCode, 200);
      assert.equal((await login(punctuation.replace('$', () => '$$'))).statusCode, 401);
      assert.equal((await login(punctuation + ' ')).statusCode, 401);
    } finally { await app.close(); }
  } finally { await data.cleanup(); }
});

test('AUTH_PASSWORD_FILE overrides env and strips only the final newline sequence', async () => {
  const data = await fixture();
  try {
    const file = path.join(data.base, 'auth.password');
    const exact = ' ' + punctuation + '\n trailing space ';
    await writeFile(file, exact + '\r\n\n');
    const env = { AUTH_PASSWORD_FILE: file, AUTH_PASSWORD: 'fixture-ignored-value' };
    assert.equal(await readPassword(env), exact);
    assert.equal(await readPassword({ AUTH_PASSWORD: punctuation }), punctuation);
    const app = await createApp({ ...data, user: credentials.user, password: await readPassword(env) });
    try {
      const login = (password: string) => app.inject({ method: 'POST', url: '/api/auth/login',
        payload: { user: credentials.user, password } });
      assert.equal((await login(exact)).statusCode, 200);
      assert.equal((await login(env.AUTH_PASSWORD)).statusCode, 401);
    } finally { await app.close(); }
    await writeFile(file, '\r\n');
    assert.equal(await readPassword(env), '');
    await assert.rejects(readPassword({ AUTH_PASSWORD_FILE: file + '.missing' }), { code: 'ENOENT' });
  } finally { await data.cleanup(); }
});

test('reader deep links carry a zero-based safe integer and retain existing routes', () => {
  assert.deepEqual(parseRoute(bookUrl('folder-id', 2)), { view: 'book', id: 'folder-id', page: 2 });
  assert.equal(parseRoute(bookUrl('folder-id', 0)).page, 0);
  assert.equal(parseRoute(bookUrl('folder-id')).page, undefined);
  for (const page of ['', '-1', '1.5', '1e3', '9007199254740992']) {
    assert.equal(parseRoute('#/book/folder-id?page=' + page).page, undefined);
  }
  assert.deepEqual(parseRoute('#/folder/folder-id'), { view: 'folder', id: 'folder-id', page: undefined });
});

test('opening a legacy database adds prefs without changing progress or favorites', async () => {
  const data = await fixture();
  try {
    const filename = path.join(data.base, 'legacy.db');
    const old = new Database(filename);
    old.exec(`
      CREATE TABLE progress (id TEXT PRIMARY KEY, page INTEGER NOT NULL, offset REAL NOT NULL, updated INTEGER NOT NULL);
      CREATE TABLE favorites (id TEXT NOT NULL, kind TEXT NOT NULL, PRIMARY KEY (id, kind));
      INSERT INTO progress VALUES ('book', 7, 0.5, 123);
      INSERT INTO favorites VALUES ('book', 'book');
    `);
    old.close();
    const store = new Store(filename);
    try {
      assert.equal(store.prefs(), null);
      assert.deepEqual(store.progress('book'), { id: 'book', page: 7, offset: 0.5, updated: 123 });
      assert.deepEqual(store.favorites(), [{ id: 'book', kind: 'book' }]);
    } finally { store.close(); }
  } finally { await data.cleanup(); }
});

test('depth migration and gap defaults preserve explicit options', async () => {
  const { defaults, normalizePrefs, showPageCount, validSettings } = await import('../server/prefs.js');
  assert.equal(Number(defaults.gap),16);
  for (const gap of ['0','8','16','24','30','custom:21']) assert.ok(validSettings({gap}));
  for (const level of ['3','depth3','2','depth10','1']) {
    const { global } = normalizePrefs({global:{...defaults, level, gap:'30'},overrides:{}});
    assert.equal(global.gap,'30');
    assert.equal(global.depth,Number(level.replace('depth','')));
    assert.equal(global.level,level==='1'?'all':'depth');
  }
  for (const depth of [0,1.5,11]) assert.equal(validSettings({depth}),false);
  for (let depth=1;depth<=10;depth++) {
    assert.ok(validSettings({depth}));
    assert.ok(showPageCount({...defaults,depth},{depth,children:1}));
    assert.ok(!showPageCount({...defaults,depth},{depth:depth-1,children:0}));
  }
  assert.ok(showPageCount({...defaults,level:'leaf'},{depth:1,children:0}));
  assert.ok(!showPageCount({...defaults,level:'none'},{depth:10,children:0}));
});
