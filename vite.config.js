import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';

let envDir = '.';
try {
  fs.accessSync('.env', fs.constants.R_OK);
} catch {
  envDir = './src';
}

export default defineConfig({
  base: process.env.VITE_BASE_PATH || './',
  envDir,
  plugins: [react()],
  server: {
    port: 3000,
    open: false,
    host: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:5000',
        changeOrigin: true
      }
    }
  }
});
