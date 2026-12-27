import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] })
  ],
  // /admin gets its own HTML file; both pages load the same src/main.tsx.
  build: {
    rolldownOptions: { input: ['index.html', 'admin/index.html'] },
  },
  // Albums API + uploaded images come from the backend (shotbyshikhar/backend, npm run dev)
  server: {
    proxy: {
      '/api': 'http://localhost:8787',
      '/uploads': 'http://localhost:8787',
    },
  },
})
