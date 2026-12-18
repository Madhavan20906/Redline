import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' is required: Forge serves Custom UI resources from a relative path.
export default defineConfig({
  plugins: [react()],
  base: './',
  build: { outDir: 'build' },
  server: { fs: { allow: ['../..'] } },   // dev harness imports the engine from src/
});
