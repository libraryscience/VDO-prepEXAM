import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'

// root की sw.js और manifest.json को dist में कॉपी करता है
const pwaFiles = () => ({
  name: 'pwa-files',
  generateBundle(_, bundle) {
    const files = ['./', './index.html', './manifest.json', ...Object.keys(bundle).map(f => './' + f)]
    const sw = readFileSync('sw.js', 'utf8')
      .replace('__VERSION__', String(Date.now()))
      .replace('__FILES__', JSON.stringify([...new Set(files)]))
    this.emitFile({ type: 'asset', fileName: 'sw.js', source: sw })
    this.emitFile({ type: 'asset', fileName: 'manifest.json', source: readFileSync('manifest.json', 'utf8') })
  }
})

export default defineConfig({ plugins: [react(), pwaFiles()] })
