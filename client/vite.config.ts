import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: { '@': path.resolve(__dirname, './src') },
  },
  server: {
    port: 3000,
    proxy: {
      '/api': { target: 'http://localhost:4000', changeOrigin: true },
      '/socket.io': { target: 'http://localhost:4000', ws: true, changeOrigin: true },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: true,
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        manualChunks: {
          // Core React — loaded immediately
          'vendor-react':   ['react', 'react-dom'],
          // Animation — loaded immediately (used in LoadingScreen)
          'vendor-motion':  ['framer-motion'],
          // Heavy chart lib — lazy-loadable (only in BottomStrip analytics tab)
          'vendor-charts':  ['recharts'],
          // Socket — loaded immediately
          'vendor-socket':  ['socket.io-client'],
          // State
          'vendor-state':   ['zustand'],
          // Maps (very small shim — actual SDK loads from CDN)
          'vendor-maps':    ['@googlemaps/js-api-loader'],
          // Date utils
          'vendor-dates':   ['date-fns'],
          // Icons
          'vendor-icons':   ['lucide-react'],
        },
      },
    },
  },
});
