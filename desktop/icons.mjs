// Draws the icons of the app from the logo.   node desktop/icons.mjs
// Windows and macOS want all sizes in one file. That is made from the largest one by the tool of Tauri:
//   tauri icon <1024 px png> -o <folder>, then keep icon.ico and icon.icns
import { readFileSync, writeFileSync } from 'node:fs'
import sharp from 'sharp'
const logo = readFileSync(new URL('../public/art/hyperflow.svg', import.meta.url))
const to = new URL('src-tauri/icons/', import.meta.url).pathname,
  big = process.argv[2]
for (const [name, size] of [['32x32', 32], ['128x128', 128], ['128x128@2x', 256], ['icon', 512], ...(big ? [['big', 1024]] : [])]) {
  // White under it, so the pink stands out on every wallpaper.
  const plate = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect x="${size * 0.05}" y="${size * 0.05}" width="${size * 0.9}" height="${size * 0.9}" rx="${size * 0.21}" fill="#fff"/></svg>`)
  const mark = await sharp(logo, { density: 600 }).resize(Math.round(size * 0.62), Math.round(size * 0.62), { fit: 'contain', background: '#0000' }).png().toBuffer()
  writeFileSync(name === 'big' ? big : to + name + '.png', await sharp(plate).composite([{ input: mark }]).png().toBuffer())
}
