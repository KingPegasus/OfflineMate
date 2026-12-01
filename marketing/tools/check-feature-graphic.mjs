// Checks the Play feature graphic against the layout rules in video/feature.html.
//   node check-feature-graphic.mjs [out.png]
// Env: PW_MODULE and PW_EXECUTABLE, as for stills.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PW_MODULE || 'playwright');
const here = path.dirname(fileURLToPath(import.meta.url));

const W = 1024, H = 500;
const CROP = (W - (H * 16) / 9) / 2; // Play's search results crop the sides to about 16:9.
const MARGIN = 13; // Extra space inside the crop.
// Where we expect Play's button: in the middle, about 118 px wide here, plus some space around it.
const BUTTON = { left: W / 2 - 67, right: W / 2 + 67, top: H / 2 - 67, bottom: H / 2 + 67 };
const MIN_TEXT_PX = 24;

const problems = [];
const browser = await chromium.launch({
  ...(process.env.PW_EXECUTABLE && { executablePath: process.env.PW_EXECUTABLE }),
});
const page = await browser.newPage({ viewport: { width: W, height: H } });
await page.goto(pathToFileURL(path.resolve(here, '..', 'video', 'feature.html')).href, { waitUntil: 'networkidle' });
await page.evaluate(() => window.READY);
const items = await page.evaluate(() =>
  [...document.querySelectorAll('[data-text]')].map((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const toBox = ({ left, right, top, bottom }) => ({ left, right, top, bottom });
    return {
      text: el.innerText.replace(/\s+/g, ' '),
      size: parseFloat(getComputedStyle(el).fontSize),
      bubble: el.classList.contains('bubble'),
      box: toBox(el.getBoundingClientRect()),
      lines: [...range.getClientRects()].filter((r) => r.width > 0).map(toBox),
    };
  }),
);
const missingFonts = await page.evaluate(() =>
  ['800 67px Outfit', '600 25px Inter'].filter((font) => !document.fonts.check(font)),
);
await browser.close();

if (!items.length) problems.push('no text found');
for (const font of missingFonts) problems.push(`font not loaded: ${font}`);
for (const { text, size, bubble, box, lines } of items) {
  if (size < MIN_TEXT_PX) problems.push(`"${text}" is ${size} px, under ${MIN_TEXT_PX}`);
  // A bubble's whole shape must fit. For other text, only its lines matter.
  for (const a of bubble ? [box] : lines) {
    if (a.left < CROP + MARGIN || a.right > W - CROP - MARGIN || a.top < 0 || a.bottom > H)
      problems.push(`"${text}" is too close to the edge: x ${Math.round(a.left)}-${Math.round(a.right)}`);
    if (a.left < BUTTON.right && a.right > BUTTON.left && a.top < BUTTON.bottom && a.bottom > BUTTON.top)
      problems.push(`"${text}" is under the play button`);
  }
  console.log(`${size}px  x ${Math.round(box.left)}-${Math.round(box.right)}  "${text}"`);
}

// The PNG's size, bit depth and colour type (8 and 2 mean 24-bit RGB with no transparency).
const out = process.argv[2] || path.resolve(here, '../out/store/feature-graphic-1024x500.png');
const png = fs.readFileSync(out);
const [w, h, depth, colour] = [png.readUInt32BE(16), png.readUInt32BE(20), png[24], png[25]];
if (w !== W || h !== H) problems.push(`the image is ${w}x${h}, not ${W}x${H}`);
if (depth !== 8 || colour !== 2) problems.push(`not a 24-bit PNG without transparency (depth ${depth}, colour type ${colour})`);
console.log(`${path.basename(out)}: ${w}x${h}, depth ${depth}, colour type ${colour}, ${Math.round(png.length / 1024)} KB`);

if (problems.length) {
  console.error(problems.map((problem) => `PROBLEM: ${problem}`).join('\n'));
  process.exit(1);
}
console.log('OK');
