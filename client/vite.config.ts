import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { medicareServiceWorker } from './pwa/build.ts'

export default defineConfig({
  plugins: [react(), medicareServiceWorker()],

  // React and its scheduler in their own file: it changes far less often than the app, so returning
  // staff keep it cached across releases, and the app's own file stays under the 500 kB guideline.
  // Reports are already loaded separately, only when opened.
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: { groups: [{ name: 'react', test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/ }] },
      },
    },
  },

  server: {
    port: 5173,
    strictPort: true,

    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: false,
        secure: false,
      },
    },
  },
})
