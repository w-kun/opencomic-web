import Database from 'better-sqlite3';

export interface Progress { id: string; page: number; offset: number; updated: number }
export type Kind = 'folder' | 'book';

export class Store {
  private db: Database.Database;

  constructor(filename: string) {
    this.db = new Database(filename);
    this.db.pragma('journal_mode = WAL');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS progress (
        id TEXT PRIMARY KEY, page INTEGER NOT NULL, offset REAL NOT NULL, updated INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS favorites (
        id TEXT NOT NULL, kind TEXT NOT NULL, PRIMARY KEY (id, kind)
      );
    `);
  }

  progress(id: string) { return this.db.prepare('SELECT * FROM progress WHERE id = ?').get(id) as Progress | undefined; }
  recent() { return this.db.prepare('SELECT * FROM progress ORDER BY updated DESC').all() as Progress[]; }
  favorites() { return this.db.prepare('SELECT * FROM favorites ORDER BY rowid DESC').all() as { id: string; kind: Kind }[]; }
  save(id: string, page: number, offset: number) {
    this.db.prepare(`INSERT INTO progress VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET page=excluded.page, offset=excluded.offset, updated=excluded.updated`)
      .run(id, page, offset, Date.now());
  }
  favorite(id: string, kind: Kind, enabled: boolean) {
    const sql = enabled ? 'INSERT OR IGNORE INTO favorites VALUES (?, ?)' : 'DELETE FROM favorites WHERE id = ? AND kind = ?';
    this.db.prepare(sql).run(id, kind);
  }
  close() { this.db.close(); }
}
