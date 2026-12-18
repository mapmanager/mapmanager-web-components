import { resolve } from 'node:path'

import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

// NiceGUI serves a registered ESM directory and maps its import name to
// `<directory>/index.js`, so the bundle must be one self-contained file named
// `index.js`. Vue and Plotly are bundled because the element mounts its own
// Vue app inside a shadow root, independent of NiceGUI's Vue instance.
export default defineConfig({
  plugins: [vue()],
  publicDir: false,
  resolve: {
    alias: {
      '@mapmanager/nicepool': resolve(import.meta.dirname, '../../packages/nicepool/src/public-api.ts'),
    },
  },
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    outDir: 'src/nicepool_nicegui/static',
    emptyOutDir: false,
    lib: {
      entry: resolve(import.meta.dirname, 'frontend/index.ts'),
      formats: ['es'],
      fileName: () => 'index.js',
    },
    rolldownOptions: { output: { codeSplitting: false } },
  },
})
