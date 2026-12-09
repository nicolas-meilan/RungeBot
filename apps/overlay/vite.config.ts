import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import tailwindcss from '@tailwindcss/vite';

const contracts = fileURLToPath(new URL('../../libs/contracts/src/', import.meta.url));

export default defineConfig(({ mode }) => {
  const { PORT, BOT_EVENTS_URL } = loadEnv(mode, process.cwd(), '');
  const serverPort = PORT || '6789';
  const target = `http://localhost:${serverPort}`;
  const eventsTarget = (BOT_EVENTS_URL || `ws://localhost:${serverPort}`).replace(/\/$/, '');
  return {
    plugins: [tailwindcss(), {
      name: 'overlay-dev-runtime',
      transformIndexHtml: {
        order: 'pre' as const,
        handler(html: string) {
          const init = `<script>const token=new URLSearchParams(location.search).get('token');if(token){const wsBase=${JSON.stringify(eventsTarget)}.replace('localhost',location.hostname);window.RUNGE_OVERLAY={token,eventsUrl:wsBase+'/events/'+encodeURIComponent(token),configUrl:'/overlay/'+encodeURIComponent(token)+'/config'};}</script>`;
          return html.replace('</head>', `${init}</head>`);
        },
      },
    }],
    // Only the Zod-free modules of the contracts (overlayText), from their sources.
    resolve: { alias: [{ find: /^@runge-bot\/contracts\/(.*)$/, replacement: `${contracts}$1` }] },
    base: '/overlay-app/',
    appType: 'spa',
    build: {
      outDir: 'dist',
      emptyOutDir: true,
      assetsDir: 'assets',
    },
    server: {
      port: 6790,
      proxy: {
        '/overlay': { target, changeOrigin: false },
        '/overlay-assets': { target, changeOrigin: false },
        '/events': { target: eventsTarget, ws: true, changeOrigin: false },
      },
    },
  };
});
