import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  output: 'server',
  adapter: cloudflare(),
  // Waddle uses signed JWT cookies rather than Astro sessions; opt out so the
  // Cloudflare adapter does not auto-inject an unused SESSION KV binding.
  session: false,
  // Sidebar links prefetch on hover, so switching views lands instantly.
  prefetch: { defaultStrategy: 'hover' },
  vite: {
    plugins: [tailwindcss()],
  },
});
