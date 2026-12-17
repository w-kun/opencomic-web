import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import bmp from 'bmp-js';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { imageTypes } from './library.js';

// Disk caches serve repeat requests. Disabling libvips' operation cache also
// releases comic file handles promptly on Windows.
sharp.cache(false);

async function decoder(source: string) {
  if (path.extname(source).toLowerCase() !== '.bmp') return sharp(source);
  const bytes = await readFile(source);
  if (bytes.length < 54 || bytes.toString('ascii', 0, 2) !== 'BM'
    || bytes.readInt32LE(18) < 1 || Math.abs(bytes.readInt32LE(22)) < 1
    || bytes.readInt32LE(18) * Math.abs(bytes.readInt32LE(22)) > 40_000_000) {
    throw new Error('Invalid BMP dimensions');
  }
  const { width, height, data } = bmp.decode(bytes);
  const rgb = Buffer.alloc(width * height * 3);
  for (let i = 0, j = 0; i < data.length; i += 4, j += 3) {
    rgb[j] = data[i + 3];
    rgb[j + 1] = data[i + 2];
    rgb[j + 2] = data[i + 1];
  }
  return sharp(rgb, { raw: { width, height, channels: 3 } });
}

export async function validateImage(source: string) {
  const { format } = await sharp(source).metadata();
  if (format !== 'jpeg' && format !== 'png' && format !== 'webp') throw new Error('Unsupported sidecar format');
}
export async function coverJpeg(source: string) {
  return (await decoder(source)).autoOrient().resize({ width: 1200, kernel: 'lanczos3', withoutEnlargement: true })
    .flatten({ background: '#ffffff' }).jpeg({ quality: 80 }).toBuffer();
}

export class Images {
  private pending = new Map<string, Promise<void>>();
  private cleanup: Promise<void> = Promise.resolve();
  constructor(private config: string, private maxPageBytes = 1024 ** 3) {}

  async send(request: FastifyRequest, reply: FastifyReply, source: string, mode: 'original' | 'thumbs' | 'pages' | 'hd', revision = 0) {
    const info = await stat(source, { bigint: true });
    const key = createHash('sha256').update(JSON.stringify([
      'v1', mode, source, String(info.mtimeNs), String(info.ctimeNs), String(info.size), revision,
    ])).digest('hex');
    const etag = '"' + key + '"';
    reply.header('ETag', etag).header('Cache-Control', 'private, no-cache');
    if (request.headers['if-none-match']?.split(',').some(value => [etag, 'W/' + etag, '*'].includes(value.trim()))) {
      return reply.code(304).send();
    }
    if (mode === 'original') {
      return reply.type(imageTypes[path.extname(source).toLowerCase()])
        .header('Content-Length', String(info.size)).send(createReadStream(source));
    }
    const directory = path.join(this.config, 'cache', mode === 'hd' ? 'pages' : mode);
    const file = path.join(directory, key + '.webp');
    if (!await stat(file).catch(() => null)) {
      let work = this.pending.get(file);
      if (!work) {
        work = this.convert(source, directory, file, mode).finally(() => this.pending.delete(file));
        this.pending.set(file, work);
      }
      await work;
    }
    let bytes: Buffer;
    try { bytes = await readFile(file); } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      await this.convert(source, directory, file, mode);
      bytes = await readFile(file);
    }
    if (mode !== 'thumbs') {
      this.cleanup = this.cleanup.then(() => this.prune(directory)).catch(() => {});
    }
    return reply.type('image/webp').send(bytes);
  }

  private async convert(source: string, directory: string, file: string, mode: 'thumbs' | 'pages' | 'hd') {
    await mkdir(directory, { recursive: true });
    const temporary = path.join(directory, randomUUID() + '.tmp');
    const bytes = await (await decoder(source)).autoOrient()
      .resize({ width: mode === 'thumbs' ? 420 : mode === 'hd' ? 2400 : 1600, kernel: 'lanczos3', withoutEnlargement: mode !== 'thumbs' })
      .webp({ quality: mode === 'thumbs' ? 82 : 80 }).toBuffer();
    try {
      await writeFile(temporary, bytes, { flag: 'wx' });
      await rename(temporary, file);
    } finally { await unlink(temporary).catch(() => {}); }
  }

  async close() { await Promise.allSettled(this.pending.values()); await this.cleanup; }

  private async prune(directory: string) {
    const entries = await Promise.all((await readdir(directory)).filter(name => /^[a-f0-9]{64}\.webp$/.test(name)).map(async name => {
      const file = path.join(directory, name);
      return { file, info: await stat(file).catch(() => null) };
    }));
    let total = entries.reduce((sum, entry) => sum + (entry.info?.size ?? 0), 0);
    entries.sort((a, b) => (a.info?.mtimeMs ?? 0) - (b.info?.mtimeMs ?? 0));
    for (const { file, info } of entries) {
      if (total <= this.maxPageBytes) break;
      if (info) {
        await unlink(file).catch(() => {});
        total -= info.size;
      }
    }
  }
}
