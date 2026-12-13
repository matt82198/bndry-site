import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://bndry.dev',
  vite: {
    server: {
      allowedHosts: true,
    },
    preview: {
      allowedHosts: true,
    },
  },
});
