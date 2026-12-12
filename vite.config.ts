import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

const pkgJsonPath = path.resolve(process.cwd(), 'package.json');
let appVersion = '1.0.0';
try {
  const pkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf-8')) as {version?: string};
  if (pkg.version && pkg.version !== '0.0.0') {
    appVersion = pkg.version;
  }
} catch {
  // fallback version
}

const buildTimestamp = new Date().toISOString();
const buildId = `${appVersion}-${buildTimestamp.replace(/[-:T.Z]/g, '').slice(0, 14)}`;

function normalizeBasePath(raw?: string): string {
  const trimmed = (raw || '/').trim();
  if (!trimmed || trimmed === '/') return '/';
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

function versionAndPagesFallbackPlugin(normalizedBase: string): Plugin {
  const versionPayload = JSON.stringify(
    {
      name: 'MARUTHAM',
      version: appVersion,
      buildId,
      builtAt: buildTimestamp,
      base: normalizedBase,
    },
    null,
    2
  );

  return {
    name: 'marutham-version-and-pages-support',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const reqPath = (req.url || '').split('?')[0];
        if (reqPath === '/version.json' || reqPath === `${normalizedBase}version.json`) {
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          res.end(versionPayload);
          return;
        }
        next();
      });
    },
    closeBundle(error?: Error): void {
      if (error) return;
      const distDir = path.resolve(process.cwd(), 'dist');
      if (!fs.existsSync(distDir)) return;

      // Emit version.json for automatic client version detection
      fs.writeFileSync(path.join(distDir, 'version.json'), versionPayload, 'utf-8');

      // Copy index.html -> 404.html for GitHub Pages SPA deep-link routing
      const indexPath = path.join(distDir, 'index.html');
      const notFoundPath = path.join(distDir, '404.html');
      if (fs.existsSync(indexPath)) {
        fs.copyFileSync(indexPath, notFoundPath);
      }

      // Copy src/assets into dist/ so root-relative URLs still resolve
      const srcAssets = path.resolve(process.cwd(), 'src/assets');
      const distAssets = path.resolve(distDir, 'src/assets');
      if (fs.existsSync(srcAssets)) {
        fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
      }
    },
  };
}

export default defineConfig(() => {
  const normalizedBase = normalizeBasePath(process.env.VITE_BASE_PATH);

  return {
    base: normalizedBase,
    define: {
      __APP_VERSION__: JSON.stringify(appVersion),
      __APP_BUILD_ID__: JSON.stringify(buildId),
      __APP_BUILT_AT__: JSON.stringify(buildTimestamp),
    },
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        filename: 'service-worker.js',
        manifestFilename: 'manifest.webmanifest',
        registerType: 'autoUpdate',
        base: normalizedBase,
        scope: normalizedBase,
        includeAssets: [
          'icon.svg',
          'pwa-192x192.png',
          'pwa-512x512.png',
          'pwa-maskable-512x512.png',
          'apple-touch-icon.png',
          'offline.html',
        ],
        manifest: {
          id: normalizedBase,
          name: 'MARUTHAM Smart Agriculture Platform',
          short_name: 'MARUTHAM',
          description:
            'AI-powered smart agriculture assistant for Indian farmers with crop diagnostics, live weather telemetry, mandi prices, and government schemes.',
          theme_color: '#14532D',
          background_color: '#F7FAF7',
          display: 'standalone',
          orientation: 'any',
          start_url: normalizedBase,
          scope: normalizedBase,
          categories: ['agriculture', 'productivity', 'utilities'],
          icons: [
            {
              src: `${normalizedBase}pwa-192x192.png`,
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${normalizedBase}pwa-512x512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: `${normalizedBase}pwa-maskable-512x512.png`,
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
            {
              src: `${normalizedBase}icon.svg`,
              sizes: 'any',
              type: 'image/svg+xml',
              purpose: 'any',
            },
          ],
        },
        workbox: {
          clientsClaim: true,
          cleanupOutdatedCaches: true,
          maximumFileSizeToCacheInBytes: 15 * 1024 * 1024,
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2}'],
          navigateFallback: `${normalizedBase}index.html`,
          navigateFallbackDenylist: [/^\/api\//, /\/version\.json$/, /\/assets\//, /\/offline\.html$/],
          runtimeCaching: [
            {
              urlPattern: /\/api\/.*/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /\/version\.json/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/.*\.supabase\.co\/.*/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/(firestore|identitytoolkit|securetoken)\.googleapis\.com\/.*/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /^https:\/\/api\.open-meteo\.com\/.*/i,
              handler: 'NetworkOnly',
            },
            {
              urlPattern: /\/assets\/images\/.*\.(webp|jpg|jpeg|png)$/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'marutham-optimized-images',
                expiration: {
                  maxEntries: 80,
                  maxAgeSeconds: 60 * 60 * 24 * 30,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'StaleWhileRevalidate',
              options: {
                cacheName: 'google-fonts-stylesheets',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 15,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: true,
          type: 'module',
          navigateFallback: 'index.html',
        },
      }),
      versionAndPagesFallbackPlugin(normalizedBase),
    ],
    resolve: {
      alias: {
        '@': path.resolve(process.cwd(), '.'),
      },
    },
    build: {
      sourcemap: false,
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: false,
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: null,
    },
  };
});
