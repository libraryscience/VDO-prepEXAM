import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.jsx'

const link = document.createElement('link')
link.rel = 'manifest'
link.href = './manifest.json'
document.head.appendChild(link)

createRoot(document.getElementById('root')).render(<App />)

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(console.error))
}
