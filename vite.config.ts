import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

// Cloudflare Web Analytics: cookieless visitor statistics. Injected into production
// builds only, so local dev servers don't send page views.
//
// Opt-out for our own browsers: visiting any page with ?analytics=off stores a flag in
// localStorage and the beacon is never loaded in that browser again; ?analytics=on
// clears it.
const beaconLoader = `(function () {
  try {
    var q = new URLSearchParams(location.search).get('analytics');
    if (q === 'off') localStorage.setItem('noAnalytics', '1');
    if (q === 'on') localStorage.removeItem('noAnalytics');
    if (localStorage.getItem('noAnalytics')) return;
  } catch (e) {}
  var s = document.createElement('script');
  s.defer = true;
  s.src = 'https://static.cloudflareinsights.com/beacon.min.js';
  s.setAttribute('data-cf-beacon', '{"token": "6888bab36742428ea43d3d008a6044a7"}');
  document.body.appendChild(s);
})();`

const cloudflareWebAnalytics: Plugin = {
  name: 'cloudflare-web-analytics',
  apply: 'build',
  transformIndexHtml: () => [{ tag: 'script', children: beaconLoader, injectTo: 'body' }],
}

export default defineConfig({
  plugins: [react(), cloudflareWebAnalytics],
  cacheDir: process.env.VITE_CACHE_DIR,
})
