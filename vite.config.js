import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// GitHub Pages project site: https://<user>.github.io/musik/
const base = '/musik/';

// Single source of truth for the version: package.json. The app reads it
// through __APP_VERSION__ so the number on screen can never drift from the
// one that was published (see src/services/changelog.js).
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
  base,
  define: {
    __APP_VERSION__: JSON.stringify(version),
  },
  // El worker de metadata se crea con { type: 'module' } y su grafo tiene
  // imports dinamicos (music-metadata), asi que necesita code-splitting: el
  // default 'iife' de Vite hace fallar el build. Ver services/metadataParser.js,
  // que ya cae al hilo principal si el navegador no soporta module workers.
  worker: {
    format: 'es',
  },
  // ffmpeg.wasm abre su propio worker con una ruta relativa: si Vite lo
  // preempaqueta en desarrollo, esa ruta deja de existir.
  optimizeDeps: {
    exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'],
  },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      strategies: 'generateSW',
      manifest: {
        name: 'Musik',
        short_name: 'Musik',
        description: 'Musik - Reproductor de música sin anuncios',
        theme_color: '#0d0b1a',
        background_color: '#0d0b1a',
        display: 'standalone',
        orientation: 'portrait-primary',
        start_url: base,
        scope: base,
        categories: ['music', 'entertainment'],
        // "Abrir con Musik" from the phone's file manager.
        file_handlers: [
          {
            action: base,
            accept: {
              'audio/mpeg': ['.mp3'],
              'audio/wav': ['.wav'],
              'audio/flac': ['.flac'],
              'audio/ogg': ['.ogg'],
              'audio/mp4': ['.m4a'],
              'audio/aac': ['.aac'],
              'audio/x-ms-wma': ['.wma'],
            },
          },
        ],
        // Sharing a song into Musik from another app. The POST is handled by
        // public/share-target-sw.js, imported into the generated service worker.
        share_target: {
          action: `${base}share-target`,
          method: 'POST',
          enctype: 'multipart/form-data',
          params: {
            files: [
              {
                name: 'audio',
                accept: ['audio/*', '.mp3', '.wav', '.flac', '.ogg', '.m4a', '.aac', '.wma'],
              },
            ],
          },
        },
        shortcuts: [
          {
            name: 'Favoritos',
            short_name: 'Favoritos',
            url: `${base}#library/tab/favorites`,
            icons: [{ src: `${base}icons/icon-192.png`, sizes: '192x192' }],
          },
          {
            name: 'Seguir escuchando',
            short_name: 'Reproductor',
            url: `${base}#player`,
            icons: [{ src: `${base}icons/icon-192.png`, sizes: '192x192' }],
          },
        ],
        icons: [
          {
            src: `${base}icons/icon-192.png`,
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: `${base}icons/icon-512.png`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: `${base}icons/icon-512.png`,
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        // Handles the share_target POST before Workbox's own routes see it.
        importScripts: ['share-target-sw.js'],
        // La app no pide nada por red: el audio sale de IndexedDB y las
        // tipografias son las del sistema. Lo unico externo es el core de
        // ffmpeg.wasm, que se baja la primera vez que hay que convertir un WMA
        // (ver services/transcoder.js); cachearlo hace que la segunda vez
        // funcione tambien sin conexion.
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/unpkg\.com\/@ffmpeg\/core.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'ffmpeg-core-cache',
              expiration: {
                maxEntries: 6,
                maxAgeSeconds: 365 * 24 * 60 * 60, // 1 year
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
    }),
  ],
  server: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
});
