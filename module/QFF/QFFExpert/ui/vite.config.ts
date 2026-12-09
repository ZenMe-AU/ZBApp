import { defineConfig } from 'vite';
export default defineConfig({ server: { host: '127.0.0.1', port: 5191, strictPort: true,
  proxy: { '/api': { target: process.env.QFF_EXPERT_API_URL || 'http://127.0.0.1:7191', changeOrigin: true, timeout: 660000, proxyTimeout: 660000 } },
} });
