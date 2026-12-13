import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://bndry.dev',
  cacheDir: './.astro/cache',
  vite: {
    cacheDir: './.astro/vite',
    server: {
      allowedHosts: true,
    },
    preview: {
      allowedHosts: true,
    },
  },
});
