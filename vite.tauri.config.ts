import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const root = __dirname

export default defineConfig({
  root,
  base: '/',
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
  },
  build: {
    outDir: resolve(root, 'dist-tauri'),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        index: resolve(root, 'index.html'),
      },
      output: {
        manualChunks(id: string) {
          if (!id.includes('node_modules')) {
            if (/[\\/]src[\\/]i18n[\\/]locales[\\/]/.test(id)) return 'i18n-locales'
            if (/[\\/]src[\\/]contracts[\\/]source-directory/.test(id)) return 'data-source-directory'
            return undefined
          }
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return 'vendor-react'
          if (id.includes('lucide-react')) return 'vendor-icons'
          return 'vendor'
        },
      },
    },
  },
  resolve: {
    alias: {
      '@': resolve(root, 'src'),
    },
  },
  plugins: [react(), tailwindcss()],
})
