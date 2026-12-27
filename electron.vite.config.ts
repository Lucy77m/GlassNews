import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'electron/main.ts'),
          'pdf-worker': resolve(__dirname, 'electron/pdf-worker.ts'),
        },
      },
    },
    plugins: [externalizeDepsPlugin()],
  },
  preload: {
    build: {
      rolldownOptions: {
        input: {
          index: resolve(__dirname, 'electron/preload.ts'),
          'reader-shortcut': resolve(__dirname, 'electron/reader-shortcut-preload.ts'),
        },
        output: {
          format: 'cjs',
          entryFileNames: '[name].cjs',
          chunkFileNames: 'chunks/[name]-[hash].cjs',
        },
      },
    },
    plugins: [externalizeDepsPlugin()],
  },
  renderer: {
    root: '.',
    build: {
      rollupOptions: {
        input: {
          index: resolve(__dirname, 'index.html'),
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
            // Let dependencies used solely by lazy views stay off the startup path.
            return undefined
          },
        },
      },
    },
    resolve: {
      alias: {
        '@': resolve(__dirname, 'src'),
      },
    },
    plugins: [react(), tailwindcss()],
  },
})
