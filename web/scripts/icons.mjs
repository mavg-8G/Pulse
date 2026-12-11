// Genera los íconos PNG de Pulse a partir del arte original (node scripts/icons.mjs).
import { chromium } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const art = readFileSync(new URL('../assets/pulse-icon.svg', import.meta.url)).toString('base64')
const targets = [
  ['icon-64.png', 64],
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['maskable-512.png', 512],
  ['apple-touch-icon.png', 180],
]
const browser = await chromium.launch({ executablePath: process.env.PULSE_CHROMIUM_PATH || undefined })
try {
  const page = await browser.newPage()
  await page.setContent(`
    <style>
      body { margin: 0; }
      img { display: block; width: 100vw; height: 100vh; }
      body.maskable { background: #eef4e9; }
      body.maskable img {
        transform: scale(.78);
      }
    </style>
    <img src="data:image/svg+xml;base64,${art}" alt="">
  `)
  await page.locator('img').evaluate((image) => image.decode())
  for (const [name, size] of targets) {
    await page.setViewportSize({ width: size, height: size })
    // El recorte de Android necesita un poco más de margen alrededor del disco.
    const style = name === 'maskable-512.png' ? 'maskable' : ''
    await page.locator('body').evaluate((body, className) => { body.className = className }, style)
    await page.screenshot({ path: fileURLToPath(new URL(`../public/icons/${name}`, import.meta.url)), omitBackground: true })
  }
} finally {
  await browser.close()
}
console.log('íconos generados')
