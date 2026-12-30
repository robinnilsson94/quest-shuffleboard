import { defineConfig } from 'vite';

export default defineConfig({
  // Relativ bas: fungerar på GitHub Pages oavsett vad repot heter.
  base: './',
  build: { chunkSizeWarningLimit: 1000 },
});
