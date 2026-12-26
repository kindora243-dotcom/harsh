// Renders public/icons/icon.svg to the PNG sizes the PWA and Android need. Requires Playwright + Chromium.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");

const svg = readFileSync("public/icons/icon.svg", "utf8");
const square = svg.replace('rx="112" ', ""); // the phone applies its own corner shape
const browser = await chromium.launch();
for (const [file, size, source] of [
  ["icon-192.png", 192, svg], ["icon-512.png", 512, svg],
  ["icon-maskable-512.png", 512, square], ["apple-touch-icon.png", 180, square],
] as const) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:${size}px}</style>${source}`);
  await page.screenshot({ path: `public/icons/${file}`, omitBackground: true });
  await page.close();
}
await browser.close();
