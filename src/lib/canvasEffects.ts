import type { AnnotationItem } from '../types';

export interface SampledColors {
  bgHex: string;
  fgHex: string;
  bgLuminance: number;
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
  );
}

function luminance(r: number, g: number, b: number): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

// Sample the exact background color around the perimeter of a text box
// and the most contrasting foreground text ink color inside the box
export function sampleBoxColors(
  imgData: ImageData,
  x: number,
  y: number,
  w: number,
  h: number
): SampledColors {
  const { width, height, data } = imgData;
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(width - 1, Math.ceil(x + w));
  const y1 = Math.min(height - 1, Math.ceil(y + h));

  const bgR: number[] = [];
  const bgG: number[] = [];
  const bgB: number[] = [];

  const pushPixel = (px: number, py: number) => {
    const cx = Math.max(0, Math.min(width - 1, px));
    const cy = Math.max(0, Math.min(height - 1, py));
    const idx = (cy * width + cx) * 4;
    bgR.push(data[idx]);
    bgG.push(data[idx + 1]);
    bgB.push(data[idx + 2]);
  };

  // Sample 2px outside top, bottom, left, right border
  const stepX = Math.max(1, Math.floor((x1 - x0) / 16));
  const stepY = Math.max(1, Math.floor((y1 - y0) / 8));
  for (let px = x0; px <= x1; px += stepX) {
    pushPixel(px, y0 - 2);
    pushPixel(px, y1 + 2);
  }
  for (let py = y0; py <= y1; py += stepY) {
    pushPixel(x0 - 2, py);
    pushPixel(x1 + 2, py);
  }

  const median = (arr: number[], def = 255) => {
    if (arr.length === 0) return def;
    const sorted = [...arr].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };

  const bR = median(bgR, 255);
  const bG = median(bgG, 255);
  const bB = median(bgB, 255);
  const bgLum = luminance(bR, bG, bB);

  // Sample interior pixels and collect pixels with strong contrast against background
  const inkPixels: Array<{ r: number; g: number; b: number; dist: number }> = [];
  const inStepX = Math.max(1, Math.floor((x1 - x0) / 28));
  const inStepY = Math.max(1, Math.floor((y1 - y0) / 14));
  for (let py = y0; py <= y1; py += inStepY) {
    for (let px = x0; px <= x1; px += inStepX) {
      const idx = (py * width + px) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const dist = Math.abs(r - bR) + Math.abs(g - bG) + Math.abs(b - bB);
      if (dist > 65) {
        inkPixels.push({ r, g, b, dist });
      }
    }
  }

  let fR = bgLum < 128 ? 245 : 20;
  let fG = bgLum < 128 ? 245 : 25;
  let fB = bgLum < 128 ? 245 : 35;

  if (inkPixels.length >= 4) {
    // Take top 35% highest-contrast ink pixels to avoid anti-aliased fringe bias
    inkPixels.sort((a, b) => b.dist - a.dist);
    const top = inkPixels.slice(0, Math.max(4, Math.floor(inkPixels.length * 0.35)));
    fR = top.reduce((s, p) => s + p.r, 0) / top.length;
    fG = top.reduce((s, p) => s + p.g, 0) / top.length;
    fB = top.reduce((s, p) => s + p.b, 0) / top.length;
  }

  return {
    bgHex: rgbToHex(bR, bG, bB),
    fgHex: rgbToHex(fR, fG, fB),
    bgLuminance: bgLum,
  };
}

// Render a circular mosaic pixelation brush stroke:
// Multiple crisp square mosaic tiles arranged inside the circular brush path!
export function renderCircularMosaicStroke(
  ctx: CanvasRenderingContext2D,
  sourceImageData: ImageData,
  w: number,
  h: number,
  ann: AnnotationItem
): void {
  const pts = ann.points;
  if (!pts || pts.length === 0) return;

  const radius = Math.max(8, ((ann.brushRadius ?? 42) / 1000) * w);
  const tileSize = Math.max(4, Math.round(((ann.mosaicSize ?? 12) / 1000) * w));

  // Interpolate points along stroke so fast mouse movement still creates a smooth circular mosaic band
  const circles: Array<{ cx: number; cy: number }> = [];
  const stepDist = Math.max(3, radius * 0.32);

  for (let i = 0; i < pts.length; i++) {
    const p1 = { cx: pts[i].x * w, cy: pts[i].y * h };
    circles.push(p1);
    if (i < pts.length - 1) {
      const p2 = { cx: pts[i + 1].x * w, cy: pts[i + 1].y * h };
      const dx = p2.cx - p1.cx;
      const dy = p2.cy - p1.cy;
      const dist = Math.hypot(dx, dy);
      if (dist > stepDist) {
        const steps = Math.ceil(dist / stepDist);
        for (let s = 1; s < steps; s++) {
          circles.push({
            cx: p1.cx + (dx * s) / steps,
            cy: p1.cy + (dy * s) / steps,
          });
        }
      }
    }
  }

  // Compute bounding box of the whole brush stroke to avoid scanning the full canvas
  let minX = w;
  let minY = h;
  let maxX = 0;
  let maxY = 0;
  for (const c of circles) {
    if (c.cx - radius < minX) minX = c.cx - radius;
    if (c.cy - radius < minY) minY = c.cy - radius;
    if (c.cx + radius > maxX) maxX = c.cx + radius;
    if (c.cy + radius > maxY) maxY = c.cy + radius;
  }

  const startCol = Math.max(0, Math.floor(minX / tileSize));
  const endCol = Math.min(Math.ceil(w / tileSize), Math.ceil(maxX / tileSize));
  const startRow = Math.max(0, Math.floor(minY / tileSize));
  const endRow = Math.min(Math.ceil(h / tileSize), Math.ceil(maxY / tileSize));

  const rSq = radius * radius;
  const srcData = sourceImageData.data;
  const srcW = sourceImageData.width;
  const srcH = sourceImageData.height;

  ctx.save();
  ctx.globalAlpha = ann.opacity ?? 1;

  // Iterate over aligned square grid cells; paint ONLY squares whose center falls inside any brush circle!
  for (let row = startRow; row <= endRow; row++) {
    const ty = row * tileSize;
    const centerY = ty + tileSize * 0.5;

    for (let col = startCol; col <= endCol; col++) {
      const tx = col * tileSize;
      const centerX = tx + tileSize * 0.5;

      let insideCircle = false;
      for (let k = 0; k < circles.length; k++) {
        const dx = centerX - circles[k].cx;
        const dy = centerY - circles[k].cy;
        if (dx * dx + dy * dy <= rSq) {
          insideCircle = true;
          break;
        }
      }
      if (!insideCircle) continue;

      // Average pixel RGB inside this square tile from the underlying page image
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let count = 0;
      const sampleStep = Math.max(1, Math.floor(tileSize / 4));
      const yEnd = Math.min(srcH, ty + tileSize);
      const xEnd = Math.min(srcW, tx + tileSize);

      for (let py = Math.max(0, ty); py < yEnd; py += sampleStep) {
        for (let px = Math.max(0, tx); px < xEnd; px += sampleStep) {
          const idx = (py * srcW + px) * 4;
          rSum += srcData[idx];
          gSum += srcData[idx + 1];
          bSum += srcData[idx + 2];
          count++;
        }
      }

      if (count > 0) {
        // Add subtle mosaic micro-contrast for authentic pixel censor feel
        const r = Math.round(rSum / count);
        const g = Math.round(gSum / count);
        const b = Math.round(bSum / count);
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(tx, ty, tileSize, tileSize);
        // Subtle 0.5px grid hairline makes the circular square mosaic visually crisp
        ctx.strokeStyle = 'rgba(255,255,255,0.08)';
        ctx.lineWidth = 0.5;
        ctx.strokeRect(tx, ty, tileSize, tileSize);
      }
    }
  }

  ctx.restore();
}

// Wrap & auto-fit text neatly inside a target rectangle (used for both PDF Text Edit & Visual Translation!)
export function drawFittedTextInBox(
  ctx: CanvasRenderingContext2D,
  text: string,
  box: { x: number; y: number; w: number; h: number },
  options: {
    color: string;
    preferredFontSizePx: number;
    bold?: boolean;
    italic?: boolean;
    align?: CanvasTextAlign;
    opacity?: number;
  }
): void {
  const cleanText = text.trim();
  if (!cleanText) return;

  const weight = options.bold ? '700' : '500';
  const style = options.italic ? 'italic ' : '';
  const fontFamily = '"Be Vietnam Pro", system-ui, -apple-system, sans-serif';

  let fontSize = Math.max(10, options.preferredFontSizePx);
  const minFont = Math.max(9, Math.min(12, box.h * 0.45));
  let wrappedLines: string[] = [];

  const wrapAtSize = (px: number): string[] => {
    ctx.font = `${style}${weight} ${px}px ${fontFamily}`;
    const rawParas = cleanText.split('\n');
    const out: string[] = [];
    for (const para of rawParas) {
      const words = para.split(/\s+/);
      let line = '';
      for (const word of words) {
        const test = line ? `${line} ${word}` : word;
        if (ctx.measureText(test).width > box.w && line) {
          out.push(line);
          line = word;
        } else {
          line = test;
        }
      }
      if (line) out.push(line);
    }
    return out;
  };

  // Auto-shrink font size slightly if translated Vietnamese text is longer than original English box
  while (fontSize >= minFont) {
    wrappedLines = wrapAtSize(fontSize);
    const totalH = wrappedLines.length * fontSize * 1.2;
    const maxLineW = wrappedLines.reduce(
      (m, l) => Math.max(m, ctx.measureText(l).width),
      0
    );
    if (totalH <= box.h * 1.18 && maxLineW <= box.w * 1.06) {
      break;
    }
    fontSize -= 1;
  }

  ctx.save();
  ctx.globalAlpha = options.opacity ?? 1;
  ctx.font = `${style}${weight} ${fontSize}px ${fontFamily}`;
  ctx.fillStyle = options.color;
  ctx.textBaseline = 'top';
  ctx.textAlign = options.align || 'left';

  const lineH = fontSize * 1.2;
  const totalTextH = wrappedLines.length * lineH;
  const startY = box.y + Math.max(0, (box.h - totalTextH) * 0.35);
  const drawX =
    options.align === 'center'
      ? box.x + box.w / 2
      : options.align === 'right'
        ? box.x + box.w
        : box.x;

  wrappedLines.forEach((line, idx) => {
    ctx.fillText(line, drawX, startY + idx * lineH);
  });
  ctx.restore();
}
