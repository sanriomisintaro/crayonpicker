// js/vision.js
// Versi kompatibel: mendukung beberapa nama export yang berbeda antar main.js

export function rgbToHex(r, g, b) {
  const to2 = (n) => n.toString(16).padStart(2, "0");
  return `#${to2(r)}${to2(g)}${to2(b)}`.toUpperCase();
}

export function hexToRgb(hex) {
  const h = String(hex || "").replace("#", "").trim();
  if (h.length !== 6) return null;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  if ([r, g, b].some((v) => Number.isNaN(v))) return null;
  return { r, g, b };
}

export function rgbDistance(a, b) {
  const dr = a.r - b.r;
  const dg = a.g - b.g;
  const db = a.b - b.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

// ============================================================
// Average color in center circle
// ============================================================
export function averageColorAtCenter(imgData, radiusPx) {
  const { data, width, height } = imgData;
  const cx = Math.floor(width / 2);
  const cy = Math.floor(height / 2);
  const r2 = radiusPx * radiusPx;

  let sumR = 0, sumG = 0, sumB = 0, count = 0;

  for (let y = cy - radiusPx; y <= cy + radiusPx; y++) {
    if (y < 0 || y >= height) continue;
    for (let x = cx - radiusPx; x <= cx + radiusPx; x++) {
      if (x < 0 || x >= width) continue;

      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy > r2) continue;

      const idx = (y * width + x) * 4;
      const a = data[idx + 3];
      if (a < 20) continue;

      sumR += data[idx];
      sumG += data[idx + 1];
      sumB += data[idx + 2];
      count++;
    }
  }

  if (!count) return { r: 0, g: 0, b: 0 };
  return {
    r: Math.round(sumR / count),
    g: Math.round(sumG / count),
    b: Math.round(sumB / count),
  };
}

// Alias export untuk kompatibilitas main.js lain
export const averageColorCenterCircle = averageColorAtCenter;

// ============================================================
// Line art
// - toLineArt(ImageData) -> ImageData
// - makeLineArt(ctxSrc, ctxDst, w, h, opts) -> void (wrapper)
// ============================================================
export function toLineArt(imgData, opts = {}) {
  const threshold = typeof opts.threshold === "number" ? opts.threshold : 120;
  const { data, width: w, height: h } = imgData;

  // grayscale
  const gray = new Uint8ClampedArray(w * h);
  for (let i = 0; i < w * h; i++) {
    const r = data[i * 4];
    const g = data[i * 4 + 1];
    const b = data[i * 4 + 2];
    gray[i] = (0.299 * r + 0.587 * g + 0.114 * b) | 0;
  }

  const out = new ImageData(w, h);
  const o = out.data;

  const gx = [-1, 0, 1, -2, 0, 2, -1, 0, 1];
  const gy = [-1, -2, -1, 0, 0, 0, 1, 2, 1];

  // default putih
  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    o[idx] = 255;
    o[idx + 1] = 255;
    o[idx + 2] = 255;
    o[idx + 3] = 255;
  }

  // sobel edges -> hitam
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      let sx = 0,
        sy = 0,
        k = 0;

      for (let yy = -1; yy <= 1; yy++) {
        for (let xx = -1; xx <= 1; xx++) {
          const v = gray[(y + yy) * w + (x + xx)];
          sx += v * gx[k];
          sy += v * gy[k];
          k++;
        }
      }

      const mag = Math.sqrt(sx * sx + sy * sy);
      if (mag > threshold) {
        const idx = (y * w + x) * 4;
        o[idx] = 0;
        o[idx + 1] = 0;
        o[idx + 2] = 0;
        o[idx + 3] = 255;
      }
    }
  }

  return out;
}

export function makeLineArt(srcCtx, dstCtx, w, h, opts = {}) {
  const img = srcCtx.getImageData(0, 0, w, h);
  const line = toLineArt(img, opts);
  dstCtx.putImageData(line, 0, 0);
}

// ============================================================
// Recolor
// - recolorToPalette(ImageData, palette) -> { image, counts }
// - recolorByNearestPalette(ctxSrc, ctxDst, w, h, palette) -> void
// ============================================================

// normalize palette: bisa [{r,g,b}], ["#FFAA00"], [{hex:"#FFAA00"}]
function normalizePalette(palette) {
  const arr = Array.isArray(palette) ? palette : [];
  const out = [];

  for (const p of arr) {
    if (!p) continue;

    if (typeof p === "string") {
      const rgb = hexToRgb(p);
      if (rgb) out.push(rgb);
      continue;
    }

    if (typeof p.hex === "string") {
      const rgb = hexToRgb(p.hex);
      if (rgb) out.push(rgb);
      continue;
    }

    if (
      typeof p.r === "number" &&
      typeof p.g === "number" &&
      typeof p.b === "number"
    ) {
      out.push({ r: p.r, g: p.g, b: p.b });
      continue;
    }
  }

  return out;
}

export function recolorToPalette(imgData, palette = []) {
  const pal = normalizePalette(palette);
  const { width: w, height: h } = imgData;

  const out = new ImageData(w, h);
  out.data.set(imgData.data);

  const counts = new Array(pal.length).fill(0);

  if (pal.length === 0) {
    return { image: out, counts };
  }

  const d = out.data;

  for (let i = 0; i < w * h; i++) {
    const idx = i * 4;
    const a = d[idx + 3];
    if (a < 10) continue;

    const r = d[idx];
    const g = d[idx + 1];
    const b = d[idx + 2];

    let best = 0;
    let bestDist = Infinity;

    // squared distance (lebih cepat)
    for (let j = 0; j < pal.length; j++) {
      const p = pal[j];
      const dr = r - p.r;
      const dg = g - p.g;
      const db = b - p.b;
      const dist = dr * dr + dg * dg + db * db;

      if (dist < bestDist) {
        bestDist = dist;
        best = j;
      }
    }

    const chosen = pal[best];
    d[idx] = chosen.r;
    d[idx + 1] = chosen.g;
    d[idx + 2] = chosen.b;
    d[idx + 3] = 255;
    counts[best]++;
  }

  return { image: out, counts };
}

export function recolorByNearestPalette(srcCtx, dstCtx, w, h, palette) {
  const img = srcCtx.getImageData(0, 0, w, h);
  const { image } = recolorToPalette(img, palette);
  dstCtx.putImageData(image, 0, 0);
}
