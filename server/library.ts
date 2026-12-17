import { createHash, randomUUID } from 'node:crypto';
import { constants, type Dirent } from 'node:fs';
import { lstat, open, readdir, realpath, rename, unlink } from 'node:fs/promises';
import path from 'node:path';
import { validateImage } from './images.js';

export class HttpError extends Error {
  constructor(public statusCode: number, message: string) { super(message); }
}

export const imageTypes: Record<string, string> = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif', '.bmp': 'image/bmp',
};
const natural = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const idFor = (relative: string) => createHash('sha256').update(relative).digest('base64url');
export const strictlyInside = (root: string, target: string) => {
  const relative = path.relative(root, target);
  return relative !== '' && relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
};

export interface Folder {
  id: string;
  name: string;
  relative: string;
  parent: string | null;
  children: string[];
  pages: string[];
  depth: number;
  totalPages: number;
  mtimeMs: number;
  firstImage?: string;
}

export class Library {
  root = '';
  rootId = idFor('');
  folders = new Map<string, Folder>();
  private listings = new Map<string, { stamp: string; entries: Dirent[] }>();
  scanTask?: Promise<void>;
  status = { running: false, indexed: 0, completedAt: null as string | null, error: null as string | null };

  constructor(private directory: string) {}

  scan() {
    if (this.status.running) return;
    this.status = { ...this.status, running: true, indexed: 0, error: null };
    this.scanTask = this.refresh().catch(() => {
      this.status.error = 'Library scan failed. Check COMICS_DIR and its permissions.';
    }).finally(() => { this.status.running = false; });
  }

  private async refresh() {
    const root = this.directory;
    if (await realpath(root) !== root) throw new HttpError(403, 'Library root changed');
    const next = new Map<string, Folder>();
    const listings = new Map<string, { stamp: string; entries: Dirent[] }>();
    const visit = async (relative: string, parent: string | null): Promise<Folder | undefined> => {
      const directory = path.join(root, relative);
      let entries: Dirent[];
      let mtimeMs: number;
      try {
        if (relative && path.relative(directory, await realpath(directory))) return;
        const info = await lstat(directory, { bigint: true });
        if (!info.isDirectory()) return;
        mtimeMs = Number(info.mtimeMs);
        const stamp = [info.dev, info.ino, info.mtimeNs, info.ctimeNs].join(':');
        const previous = this.listings.get(relative);
        entries = previous?.stamp === stamp ? previous.entries : (await readdir(directory, { withFileTypes: true }))
          .filter(entry => !entry.name.startsWith('.'))
          .sort((a, b) => natural.compare(a.name, b.name) || a.name.localeCompare(b.name));
        listings.set(relative, { stamp, entries });
      } catch (error) {
        if (relative && (error as NodeJS.ErrnoException).code === 'ENOENT') return;
        throw error;
      }
      const folder: Folder = {
        id: idFor(relative.split(path.sep).join('/')), name: relative ? path.basename(relative) : '漫画库',
        relative, parent, mtimeMs, totalPages: 0, depth: relative ? relative.split(path.sep).length : 0, children: [], pages: [],
      };
      for (const entry of entries) {
        const child = path.join(relative, entry.name);
        if (entry.isDirectory()) {
          const result = await visit(child, folder.id);
          if (result) {
            folder.children.push(result.id);
            folder.totalPages += result.totalPages;
            folder.mtimeMs = Math.max(folder.mtimeMs, result.mtimeMs);
            folder.firstImage ??= result.firstImage;
          }
        } else if (entry.isFile() && imageTypes[path.extname(entry.name).toLowerCase()]) {
          folder.pages.push(child);
        }
      }
      if (relative && !folder.pages.length && !folder.children.length) return;
      folder.totalPages += folder.pages.length;
      for (let i = 0; i < folder.pages.length; i += 16) {
        const times = await Promise.all(folder.pages.slice(i, i + 16).map(async page =>
          (await lstat(path.join(root, page))).mtimeMs));
        folder.mtimeMs = Math.max(folder.mtimeMs, ...times);
      }
      folder.firstImage = folder.pages[0] ?? folder.firstImage;
      next.set(folder.id, folder);
      this.status.indexed = next.size;
      return folder;
    };
    await visit('', null);
    this.root = root;
    this.folders = next;
    this.listings = listings;
    this.status.completedAt = new Date().toISOString();
  }

  get(id: string) {
    const folder = this.folders.get(id === 'root' ? this.rootId : id);
    if (!folder) throw new HttpError(this.status.running ? 503 : 404, 'Folder unavailable');
    return folder;
  }

  ancestors(folder: Folder) {
    const result = [folder];
    for (let parent = folder.parent; parent;) {
      const ancestor = this.get(parent);
      result.unshift(ancestor);
      parent = ancestor.parent;
    }
    return result;
  }

  async safeFile(relative: string) {
    const candidate = path.join(this.root, relative);
    if (!strictlyInside(this.root, candidate)) throw new HttpError(403, 'Outside library');
    try {
      if (await realpath(candidate) !== candidate || !(await lstat(candidate)).isFile()) {
        throw new HttpError(403, 'Unsafe file');
      }
      return candidate;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new HttpError(404, 'File missing');
      throw error;
    }
  }

  async cover(folder: Folder) {
    if (folder.relative) {
      try {
        const sidecar = await this.safeFile(folder.relative + '.tbn');
        await validateImage(sidecar);
        return sidecar;
      } catch { /* Missing or unreadable sidecars fall back to the first page. */ }
    }
    if (!folder.firstImage) throw new HttpError(404, 'No cover');
    return this.safeFile(folder.firstImage);
  }

  async writeCover(book: Folder, page: number, targetId: string, jpeg: (source: string) => Promise<Buffer>) {
    const target = this.ancestors(book).find(folder => folder.id === targetId && folder.relative);
    if (!target) throw new HttpError(400, 'Cover target must be a book or ancestor below the library root');
    const relative = book.pages[page];
    if (!relative) throw new HttpError(404, 'Page not found');
    const bytes = await jpeg(await this.safeFile(relative));
    await this.updateSidecar(target, bytes);
  }

  async deleteCover(target: Folder) {
    if (!target.relative || this.get(target.id) !== target) throw new HttpError(400, 'Invalid cover target');
    await this.updateSidecar(target);
  }

  private async updateSidecar(target: Folder, bytes?: Buffer) {
    const directory = path.join(this.root, target.relative);
    const sidecar = directory + '.tbn';
    const parent = path.dirname(directory);

    const verify = async () => {
      if (!strictlyInside(this.root, directory) || !strictlyInside(this.root, sidecar)
        || path.extname(sidecar) !== '.tbn' || await realpath(parent) !== parent
        || await realpath(directory) !== directory || !(await lstat(directory)).isDirectory()) {
        throw new HttpError(403, 'Unsafe cover target');
      }
      const stats = await lstat(sidecar).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') throw error;
        return null;
      });
      if (stats && (!stats.isFile() || stats.nlink !== 1 || await realpath(sidecar) !== sidecar)) {
        throw new HttpError(403, 'Unsafe sidecar');
      }
    };
    const temporaryName = '.opencomic-cover-' + randomUUID() + '.tmp';
    let staging = path.join(parent, temporaryName);
    let destination = sidecar;
    let parentHandle: Awaited<ReturnType<typeof open>> | undefined;
    let created = false;
    let parentIdentity: Awaited<ReturnType<typeof lstat>> | undefined;
    try {
      await verify();
      parentIdentity = await lstat(parent);
      if (process.platform === 'linux') {
        parentHandle = await open(parent, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
        const descriptor = '/proc/self/fd/' + parentHandle.fd;
        if (await realpath(descriptor) !== parent) throw new HttpError(403, 'Cover directory changed');
        staging = path.join(descriptor, temporaryName);
        destination = path.join(descriptor, path.basename(sidecar));
      }
      if (!bytes) {
        await verify();
        const current = await lstat(parent);
        if (current.ino !== parentIdentity.ino || current.dev !== parentIdentity.dev) throw new HttpError(403, 'Cover directory changed');
        await unlink(destination).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') throw error;
        });
        return;
      }
      const file = await open(staging, constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY);
      created = true;
      try { await file.writeFile(bytes); await file.sync(); } finally { await file.close(); }
      await verify();
      const current = await lstat(parent);
      if (current.ino !== parentIdentity.ino || current.dev !== parentIdentity.dev) throw new HttpError(403, 'Cover directory changed');
      await rename(staging, destination);
      created = false;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new HttpError(403, 'Cover target changed');
      throw error;
    } finally {
      try {
        if (created && parentHandle) await unlink(staging).catch(() => {});
        else if (created && parentIdentity && await realpath(parent).catch(() => '') === parent) {
          const current = await lstat(parent);
          if (current.ino === parentIdentity.ino && current.dev === parentIdentity.dev) await unlink(staging).catch(() => {});
        }
      } finally {
        await parentHandle?.close();
      }
    }
  }
}
