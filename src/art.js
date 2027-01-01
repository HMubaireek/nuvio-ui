'use strict';
const path = require('path');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');

// Each weight gets its own family name, so the renderer can never pick a synthetic bold.
const FONTS = { EnBold: 'Poppins-Bold', EnSemi: 'Poppins-SemiBold', EnMedium: 'Poppins-Medium', ArBold: 'Tajawal-Bold', ArMedium: 'Tajawal-Medium' };
for (const [name, file] of Object.entries(FONTS)) {
  if (!GlobalFonts.registerFromPath(path.join(__dirname, '..', 'fonts', `${file}.ttf`), name)) throw new Error(`Font failed to load: ${file}`);
}
const ENGLISH = 'EnBold, ArBold';
const ARABIC = 'ArBold, EnSemi';

function wrap(ctx, text, maxWidth) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(candidate).width > maxWidth) { lines.push(line); line = word; } else line = candidate;
  }
  if (line) lines.push(line);
  return lines;
}

/** Largest size (stepping down) at which text fits maxLines; ellipsis only at the smallest size. */
function fit(ctx, text, family, { max, min, maxWidth, maxLines }) {
  for (let size = max; ; size -= 2) {
    ctx.font = `${size}px ${family}`;
    const lines = wrap(ctx, text, maxWidth);
    if (lines.length <= maxLines && lines.every((l) => ctx.measureText(l).width <= maxWidth)) return { size, lines };
    if (size <= min) {
      const kept = lines.slice(0, maxLines);
      let last = kept[maxLines - 1] || kept[kept.length - 1];
      while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1).trimEnd();
      kept[kept.length - 1] = `${last}…`;
      return { size, lines: kept };
    }
  }
}

function drawLines(ctx, block, family, x, bottom, lineHeight, rtl, align = 'left') {
  ctx.font = `${block.size}px ${family}`;
  ctx.direction = rtl ? 'rtl' : 'ltr';
  ctx.textAlign = align;
  ctx.textBaseline = 'alphabetic';
  block.lines.forEach((line, i) => ctx.fillText(line, x, bottom - (block.lines.length - 1 - i) * block.size * lineHeight));
  return block.lines.length * block.size * lineHeight;
}

/** Wide card: backdrop, dark fade, English title, Arabic title under it, optional date badge. */
async function card({ title, arabic, badge, image }) {
  const W = 640;
  const H = 360;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#16181d';
  ctx.fillRect(0, 0, W, H);
  if (image) {
    const img = await loadImage(image);
    const scale = Math.max(W / img.width, H / img.height);
    ctx.drawImage(img, (W - img.width * scale) / 2, (H - img.height * scale) / 2, img.width * scale, img.height * scale);
  }
  const fade = ctx.createLinearGradient(0, H * 0.3, 0, H);
  fade.addColorStop(0, 'rgba(8,9,12,0)');
  fade.addColorStop(0.55, 'rgba(8,9,12,0.62)');
  fade.addColorStop(1, 'rgba(8,9,12,0.95)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, W, H);

  const x = 28;
  const maxWidth = W - x * 2;
  let bottom = H - 28;
  if (arabic) {
    ctx.fillStyle = '#d9dade'; // opaque: translucent ink shows seams where Arabic letters join
    const block = fit(ctx, arabic, ARABIC, { max: 26, min: 20, maxWidth, maxLines: 1 });
    bottom -= drawLines(ctx, block, ARABIC, x, bottom, 1.35, true) + 2;
  }
  ctx.fillStyle = '#ffffff';
  drawLines(ctx, fit(ctx, title, ENGLISH, { max: 44, min: 30, maxWidth, maxLines: 2 }), ENGLISH, x, bottom, 1.12, false);

  if (badge) {
    ctx.font = '22px ArBold, EnSemi';
    const width = ctx.measureText(badge).width + 28;
    ctx.fillStyle = '#e50914';
    ctx.beginPath();
    ctx.roundRect(20, 20, width, 40, 8);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.direction = 'rtl';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(badge, 34, 41);
  }
  return canvas.encode('jpeg', 84);
}

/**
 * Transparent title art for the large banner and details page. Nuvio shows it at 220x100 dp, above a description it
 * can only draw in one plain style, so the Arabic title is drawn here: bold, a little larger than that text, and
 * on the right edge, where the Arabic interface starts its lines.
 */
async function logo({ title, arabic }) {
  const W = 660;
  const H = 300;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 2;
  const maxWidth = W - 16;
  const right = W - 4;
  let bottom = H - 34; // room for the dots under letters such as ي
  if (arabic) {
    ctx.fillStyle = '#ffffff';
    const block = fit(ctx, arabic, ARABIC, { max: 50, min: 34, maxWidth, maxLines: 1 });
    bottom -= drawLines(ctx, block, ARABIC, right, bottom, 1.35, true, 'right') + 4;
  }
  ctx.fillStyle = '#ffffff';
  // One line while it stays large enough to read from the sofa, otherwise two.
  const oneLine = fit(ctx, title, ENGLISH, { max: 92, min: 64, maxWidth, maxLines: 1 });
  const block = oneLine.lines[0] === title ? oneLine : fit(ctx, title, ENGLISH, { max: 84, min: 44, maxWidth, maxLines: 2 });
  drawLines(ctx, block, ENGLISH, right, bottom, 1.08, false, 'right');
  return canvas.encode('png');
}

module.exports = { card, logo };
