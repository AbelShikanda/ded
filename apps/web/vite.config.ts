import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const base = process.env.VITE_BASE || '/';

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: ['favicon.svg', 'icons/apple-touch-icon.png', 'icons/icon-192.png', 'icons/icon-512.png', 'screenshots/desktop.png', 'screenshots/mobile.png'],
      manifest: {
        id: base,
        name: 'Digital Executive Diary',
        short_name: 'Executive Diary',
        description: 'A premium personal diary, executive assistant and knowledge environment.',
        lang: 'en',
        dir: 'ltr',
        categories: ['productivity', 'business', 'lifestyle'],
        theme_color: '#0c0b0a',
        background_color: '#0c0b0a',
        display: 'standalone',
        display_override: ['window-controls-overlay', 'standalone', 'minimal-ui'],
        orientation: 'any',
        start_url: base,
        scope: base,
        launch_handler: { client_mode: 'focus-existing' },
        prefer_related_applications: false,
        icons: [
          { src: `${base}icons/icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: `${base}icons/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: `${base}icons/icon-maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'Today’s diary', short_name: 'Diary', description: 'Open today’s diary page', url: `${base}diary`, icons: [{ src: `${base}icons/icon-192.png`, sizes: '192x192', type: 'image/png' }] },
          { name: 'My Day', short_name: 'My Day', description: 'Today’s priorities and agenda', url: `${base}day`, icons: [{ src: `${base}icons/icon-192.png`, sizes: '192x192', type: 'image/png' }] },
          { name: 'Entry Inbox', short_name: 'Inbox', description: 'Capture an undated thought', url: `${base}inbox`, icons: [{ src: `${base}icons/icon-192.png`, sizes: '192x192', type: 'image/png' }] },
          { name: 'New task', short_name: 'New task', description: 'Add a task quickly', url: `${base}tasks?new=1`, icons: [{ src: `${base}icons/icon-192.png`, sizes: '192x192', type: 'image/png' }] },
        ],
        screenshots: [
          { src: `${base}screenshots/desktop.png`, sizes: '1280x720', type: 'image/png', form_factor: 'wide', label: 'Executive Diary home dashboard' },
          { src: `${base}screenshots/mobile.png`, sizes: '540x960', type: 'image/png', form_factor: 'narrow', label: 'Diary on mobile' },
        ],
        share_target: {
          action: `${base}inbox`,
          method: 'GET',
          params: { title: 'title', text: 'text', url: 'url' },
        },
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webp,json,webmanifest,woff,woff2}'],
        navigateFallback: `${base}index.html`,
        navigateFallbackDenylist: [/(^|\/)api($|\/)/],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: false,
        runtimeCaching: [
          {
            urlPattern: ({ url }) => /(^|\/)api(\/|$)/.test(url.pathname),
            handler: 'NetworkOnly',
          },
          {
            urlPattern: ({ request, url }) => request.destination === 'image' && url.origin === self.location.origin,
            handler: 'StaleWhileRevalidate',
            options: { cacheName: 'ded-images', expiration: { maxEntries: 120, maxAgeSeconds: 7 * 24 * 60 * 60 } },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (!id.includes('node_modules')) return;
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom|zustand)[\\/]/.test(id)) return 'framework';
          if (/[\\/]node_modules[\\/]dexie[\\/]/.test(id)) return 'local-data';
          if (/[\\/]node_modules[\\/]lucide-react[\\/]/.test(id)) return 'icons';
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY || 'http://localhost:8400',
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY || 'http://localhost:8400',
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
  },
} as any);
