import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import sharp from 'sharp';

export const credentials = { user: 'fixture-user', password: 'fixture-password' };
export async function fixture() {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), 'opencomic-test-')));
  const cleanup = () => rm(base, { recursive: true, force: true, maxRetries: 4, retryDelay: 75 });
  try {
    const comics = path.join(base, 'comics');
    const config = path.join(base, 'config');
    const series = path.join(comics, 'Collection', 'Language', 'Series');
    const book = path.join(series, 'Book 2');
    const otherBook = path.join(series, 'Book 10');
    const png = await sharp({ create: { width: 320, height: 480, channels: 3, background: '#cc3020' } }).png().toBuffer();
    const jpeg = await sharp({ create: { width: 1800, height: 1000, channels: 3, background: '#3355dd' } }).jpeg().toBuffer();
    const webp = await sharp({ create: { width: 90, height: 150, channels: 3, background: '#228844' } }).webp().toBuffer();
    for (const folder of [book, otherBook, path.join(comics, 'Video'), path.join(comics, 'Audio'), path.join(comics, '.Hidden')]) {
      await mkdir(folder, { recursive: true });
    }
    const files = new Map<string, Buffer>([
      [path.join(book, '10.PNG'), png],
      [path.join(book, '2.jpg'), jpeg],
      [path.join(book, '1.webp'), webp],
      [path.join(otherBook, '1.png'), png],
      [path.join(series, 'direct.png'), png],
      [path.join(book, 'notes.txt'), Buffer.from('notes')],
      [path.join(comics, '.Hidden', '1.png'), png],
      [path.join(comics, 'Video', 'clip.mp4'), Buffer.from('video')],
      [path.join(comics, 'Audio', 'sample.mp3'), Buffer.from('audio')],
    ]);
    for (const [file, bytes] of files) await writeFile(file, bytes);
    await writeFile(book + '.tbn', png);
    return { base, comics, config, series, book, otherBook, png, jpeg, webp, files, cleanup };
  } catch (error) {
    await cleanup();
    throw error;
  }
}

export async function waitForScan(status: () => Promise<{ running: boolean; error: string | null }>) {
  for (let attempt = 0; attempt < 120; attempt++) {
    const result = await status();
    if (result.error) throw new Error(result.error);
    if (!result.running) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  throw new Error('Scan timed out');
}
