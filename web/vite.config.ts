import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

export default defineConfig({ plugins: [react(), tailwind(), {
  name: 'gzip-assets',
  apply: 'build',
  async writeBundle({ dir }, bundle) {
    if (!dir) return;
    for (const file of Object.values(bundle)) {
      if (!/\.(js|css)$/.test(file.fileName)) continue;
      const target = join(dir, file.fileName);
      await writeFile(target + '.gz', gzipSync(await readFile(target)));
    }
  },
}] });
