import { networkInterfaces } from 'node:os'
import basicSsl from '@vitejs/plugin-basic-ssl'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const lanDomains = Object.values(networkInterfaces())
  .flatMap((interfaces) => interfaces ?? [])
  .filter((networkInterface) => (
    !networkInterface.internal
    && networkInterface.family === 'IPv4'
  ))
  .map((networkInterface) => networkInterface.address)

// NokshiGhor Vite Configuration
export default defineConfig({
  plugins: [react(), basicSsl({ domains: ['localhost', '127.0.0.1', ...lanDomains] })],
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8001',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
})
