import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';
import { handleYtProxy } from './server/ytProxy.ts';

/** Serves the metadata proxy at /api/yt during `vite dev` and `vite preview`. */
function larpifyProxy(): Plugin {
  // Must return void: a returned function would be treated as a post-middleware hook.
  const mount = (server: { middlewares: { use: (path: string, fn: (req: any, res: any) => void) => unknown } }): void => {
    server.middlewares.use('/api/yt', (req, res) => void handleYtProxy(req, res));
  };
  return { name: 'larpify-yt-proxy', configureServer: mount, configurePreviewServer: mount };
}

const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react(), tailwindcss(), larpifyProxy()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  clearScreen: false,
  server: {
    port: Number(process.env.PORT) || 5173,
    strictPort: true,
    // 127.0.0.1 (not just ::1) so Spotify's loopback redirect URI works.
    host: host || '127.0.0.1',
    hmr: host ? { protocol: 'ws', host, port: 1421 } : undefined,
    watch: { ignored: ['**/src-tauri/**'] },
  },
  envPrefix: ['VITE_', 'TAURI_ENV_*'],
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks: (id: string) => {
          if (id.includes('youtubei.js')) return 'ytmusic';
          if (id.includes('@supabase')) return 'supabase';
          if (id.includes('framer-motion') || id.includes('motion-dom')) return 'motion';
          if (id.includes('node_modules/react')) return 'react';
          return undefined;
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
  },
} as any);
