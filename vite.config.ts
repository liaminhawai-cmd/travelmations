import { createReadStream, existsSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const root = fileURLToPath(new URL('.', import.meta.url));

// GitHub Pages serves the root of the repository, so the build is written there: index.html and assets/.
// earth/ already lives there and is shared by the built site and the dev server.
export default defineConfig(({ command, mode }) => ({
  root: 'app',
  base: './',
  publicDir: false as const,
  worker: { format: 'es' as const },
  // The viewer is one plain script, pasted whole into exported pages.
  build: mode === 'viewer'
    ? { outDir: '../assets', emptyOutDir: false, chunkSizeWarningLimit: 3000, lib: { entry: `${root}app/src/viewer.ts`, name: 'viewer', formats: ['iife' as const], fileName: () => 'viewer.js' } }
    : { outDir: '..', emptyOutDir: false, chunkSizeWarningLimit: 3000 },
  test: { root },
  plugins: [{
    name: 'earth-tiles',
    configureServer(server) {
      server.middlewares.use('/earth', (req, res, next) => {
        const file = `${root}earth/${(req.url ?? '').slice(1)}`;
        if (!/^\/[\w-]+\.(jpg|bin)$/.test(req.url ?? '') || !existsSync(file)) return next();
        res.setHeader('Content-Type', file.endsWith('.jpg') ? 'image/jpeg' : 'application/octet-stream');
        createReadStream(file).pipe(res);
      });
    },
    buildStart() { if (command === 'build' && mode === 'production') rmSync(`${root}assets`, { recursive: true, force: true }); },
  }],
}));
