import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, loadEnv } from 'vite'
import { createMapsApiPlugin, createMapsIndexPlugin, resolveMapsDirectory } from './scripts/dev/mapsApiPlugin.mjs'
import { createDevLogPlugin } from './scripts/dev/devLogPlugin.mjs'

const mapsDir = resolveMapsDirectory(__dirname)

const cleanRoutes = [
  { path: '/game', file: '/game.html' },
  { path: '/hamlets', file: '/hamlets.html' },
  { path: '/world', file: '/world.html' },
  { path: '/missions', file: '/missions.html' },
  { path: '/profile', file: '/profile.html' },
  { path: '/editor', file: '/editor.html' },
  { path: '/settings', file: '/settings.html' },
  { path: '/privacy', file: '/privacy.html' },
  { path: '/terms', file: '/terms.html' },
  { path: '/legal', file: '/legal.html' },
  { path: '/credits', file: '/credits.html' },
  { path: '/assets', file: '/assets.html' },
]

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  // A worktree (scripts/claude-worktree-create.sh) pins its own dev port in .env.local so it runs beside the main checkout (5173).
  // Unset = Vite's default. Set = strict: a busy port fails instead of silently moving to another one.
  const devPort = loadEnv(mode, __dirname, 'VITE_').VITE_DEV_PORT
  return {
  server: {
    ...(devPort ? { port: Number(devPort), strictPort: true } : {}),
    // The Rust server (on this machine, or the VPS behind the tunnel of deploy/server.sh), reached from the game's own address: the saved
    // games over HTTP, the server-computed days over a WebSocket.
    proxy: {
      '/anoria-ws': { target: 'ws://127.0.0.1:3000', ws: true, rewrite: () => '/ws' },
      // The server counts the login tries by the visitor's address, which the proxy in front gives it (nginx on the VPS).
      '/anoria-api': { target: 'http://127.0.0.1:3000', rewrite: (path) => path.replace(/^\/anoria-api/, '/api'), headers: { 'X-Real-IP': '127.0.0.1' } },
    },
  },

  base: '/',

  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsDir: 'assets',
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        game: resolve(__dirname, 'game.html'),
        hamlets: resolve(__dirname, 'hamlets.html'),
        world: resolve(__dirname, 'world.html'),
        missions: resolve(__dirname, 'missions.html'),
        profile: resolve(__dirname, 'profile.html'),
        editor: resolve(__dirname, 'editor.html'),
        settings: resolve(__dirname, 'settings.html'),
        privacy: resolve(__dirname, 'privacy.html'),
        terms: resolve(__dirname, 'terms.html'),
        legal: resolve(__dirname, 'legal.html'),
        credits: resolve(__dirname, 'credits.html'),
        assets: resolve(__dirname, 'assets.html'),
        placement: resolve(__dirname, 'placement.html'),
      },
    },
  },
  plugins: [
    createMapsApiPlugin(mapsDir),
    createMapsIndexPlugin(mapsDir),
    createDevLogPlugin(__dirname),
    {
      // The game's version (package.json, raised by deploy/front.sh at each publication) replaces {{APP_VERSION}} in the pages, in `vite` and in `vite build`.
      name: 'inject-app-version',
      transformIndexHtml: {
        order: 'pre',
        handler(html) {
          const { version } = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8'))
          if (typeof version !== 'string' || version === '') throw new Error('package.json has no "version": the pages cannot show the game version')
          return html.replaceAll('{{APP_VERSION}}', version)
        },
      },
    },
    {
      // The home menu's "Prefab" entry starts a development city: it stays on localhost (`vite`), the production build (`vite build`) leaves it out of the page.
      name: 'drop-dev-only-menu-entries',
      apply: 'build',
      transformIndexHtml(html) {
        return html.replace(/\s*<a [^>]*data-boot-mode="prefab"[^>]*>[\s\S]*?<\/a>/, '')
      },
    },
    {
      name: 'rewrite-clean-routes',
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          if (!req.url) {
            next();
            return;
          }
          const pathname = req.url.split('?')[0];
          const match = cleanRoutes.find((r) => pathname === r.path || pathname === `${r.path}/`);
          if (match) {
            req.url = match.file;
          } else if (/^\/game\/[0-9a-f-]{36}\/?$/i.test(pathname)) {
            req.url = '/game.html';
          }
          next();
        });
      },
    },
    // PWA (vite-plugin-pwa / workbox) removed 2026-09-07 — not needed right
    // now, and workbox-build's dependency tree was tripping Socket
    // Firewall's supply-chain trust check on install (blocking every
    // `pnpm install`). See src/pwa.js for how to restore it: re-add
    // `vite-plugin-pwa`/`workbox-window`/`@vite-pwa/assets-generator` to
    // package.json, re-import `VitePWA` here, and paste the removed plugin
    // config back (kept in git history on this commit).
  ],
  }
})
