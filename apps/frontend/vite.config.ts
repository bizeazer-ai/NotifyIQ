import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import path from 'path'

// https://vite.dev/config/
export default defineConfig({
  envDir: path.resolve(import.meta.dirname, '../../'),
  plugins: [react()],
  server: {
    headers: {
      'Permissions-Policy': 'unload=*',
    },
    allowedHosts: ["elaborate-tribune-geography.ngrok-free.dev","console.notifyiq.app"],
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
    },
  },
  preview: {
    headers: {
      'Permissions-Policy': 'unload=*',
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },

  },
})
