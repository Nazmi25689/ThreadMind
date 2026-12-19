import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { aiProxyPlugin } from './server/ai-middleware.mjs'

export default defineConfig({
  base: './',
  plugins: [react(), aiProxyPlugin()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
})
