import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3001,
    proxy: {
      '/config': {
        target: 'http://localhost:3002',
        changeOrigin: true,
      },
      '/configs': {
        target: 'http://localhost:3002',
        changeOrigin: true,
      },
      '/health': {
        target: 'http://localhost:3002',
        changeOrigin: true,
      },
      '/agents': {
        target: 'http://localhost:3002',
        changeOrigin: true,
      },
      '/agent': {
        target: 'http://localhost:3002',
        changeOrigin: true,
      },
      '/editor': {
        target: 'http://localhost:3002',
        changeOrigin: true,
      },
      '/ws': {
        target: 'ws://localhost:3002',
        ws: true,
      },
    },
  },
  // Handle SPA routing for config-based paths like /technician-only, /full-featured
  appType: 'spa'
})
