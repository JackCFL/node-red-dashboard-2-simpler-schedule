import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import cssInjectedByJsPlugin from 'vite-plugin-css-injected-by-js'

export default defineConfig({
  plugins: [
    vue(),
    cssInjectedByJsPlugin()
  ],
  build: {
    lib: {
      entry: './ui/index.js',
      name: 'ui-simpler-schedule',
      fileName: (format) => `ui-scheduler.${format}.js`,
      formats: ['umd']
    },
    rollupOptions: {
      external: ['vue'],
      output: {
        globals: {
          vue: 'Vue'
        },
        exports: 'named',
        name: 'ui-simpler-schedule'
      }
    },
    outDir: './resources',
    emptyOutDir: true
  }
})


