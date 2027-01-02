import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const fromRoot = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: [
      // The sherpaw package exports the init helper but not the raw Emscripten
      // factory; point at the prebuilt factory so we can hand it the cached wasm
      // binary and model files read from Cache Storage.
      { find: /^@sherpaw\/asr-factory$/, replacement: fromRoot('./node_modules/@sherpaw/asr/dist/asr-B3QtWJoU.js') },
    ],
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icons/apple-touch-icon.png', 'icons/favicon.svg'],
      manifest: {
        name: '小芽日记 · 宝宝成长记录',
        short_name: '小芽日记',
        description: '把宝宝的身高、体重、头围记下来，看看在同龄人中的位置。本地优先，可选用端到端加密的家庭同步。',
        lang: 'zh-CN',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'portrait-primary',
        background_color: '#F3EDE0',
        theme_color: '#F3EDE0',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2,png,svg,webmanifest}'],
        navigateFallback: '/index.html',
        // Only the app shell is an SPA route. Typing an API URL into the address
        // bar is a navigation request too — let /api/* reach the Worker instead
        // of answering it with the cached index.html.
        navigateFallbackDenylist: [/^\/api\//],
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true
      }
    })
  ],
  server: { port: 5173, strictPort: true }
});
