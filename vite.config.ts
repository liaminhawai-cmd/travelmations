import { defineConfig } from 'vite';

// Relative paths, so the build works from any folder of any static host.
export default defineConfig({ base: './', worker: { format: 'es' }, build: { chunkSizeWarningLimit: 3000 } });
