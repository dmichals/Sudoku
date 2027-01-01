import { defineConfig } from 'vite';

// './' makes asset paths relative, so the build works on a GitHub Pages
// project site (https://<user>.github.io/<repo>/) without hardcoding the repo name.
export default defineConfig({
  base: './',
  build: { outDir: '../', emptyOutDir: false },
});
