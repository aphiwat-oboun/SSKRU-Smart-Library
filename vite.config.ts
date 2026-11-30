import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

function loadSskruProgramConfig(): Record<string, unknown> {
  const secretPath = path.resolve(__dirname, 'src/config/sskruPrograms.secret.json');
  if (fs.existsSync(secretPath)) {
    try {
      return JSON.parse(fs.readFileSync(secretPath, 'utf8'));
    } catch {
      // fallback to env
    }
  }
  const rawEnv = (process.env.VITE_SSKRU_PROGRAMS_JSON || '').trim();
  if (rawEnv) {
    try {
      return JSON.parse(rawEnv);
    } catch {
      // ignore invalid env json
    }
  }
  return {};
}

export default defineConfig({
  plugins: [react()],
  base: './',
  define: {
    __SSKRU_PROGRAM_CONFIG__: JSON.stringify(loadSskruProgramConfig())
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        entryFileNames: 'assets/app.js',
        chunkFileNames: 'assets/[name].js',
        assetFileNames: (assetInfo) => {
          if (assetInfo.name && assetInfo.name.endsWith('.css')) {
            return 'assets/app.css';
          }
          return 'assets/[name][extname]';
        }
      }
    }
  }
});
