import type { Heatmap } from '../types';

/**
 * Turns the server's per-cell, per-hour risk levels into a smooth weather field.
 *
 * The server sends a coarse grid. Drawing each cell as a square looks like a chessboard,
 * so instead we blend neighbouring cells (smoothstep bilinear) into a canvas, colour the
 * blended value with a continuous ramp, and fade the edges of the corridor. The field is
 * also blended between two forecast hours, so playback drifts instead of jumping.
 * Pixels are laid out in Web Mercator space so the image lines up with the basemap.
 */

type RGB = [number, number, number];

// Same hues as the discrete risk colours used on route segments and checkpoints.
export const RAMP_STOPS: RGB[] = [
  [46, 157, 91], // Low
  [242, 183, 5], // Moderate
  [240, 123, 22], // High
  [211, 47, 47], // Severe
  [91, 26, 140], // No Travel
];

const LUT_SIZE = 256;
const LUT: RGB[] = Array.from({ length: LUT_SIZE }, (_, k) => {
  const v = (k / (LUT_SIZE - 1)) * (RAMP_STOPS.length - 1);
  const i = Math.min(RAMP_STOPS.length - 2, Math.floor(v));
  const f = v - i;
  const a = RAMP_STOPS[i];
  const b = RAMP_STOPS[i + 1];
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
});

const smooth = (t: number) => t * t * (3 - 2 * t);
const mercY = (latDeg: number) => Math.log(Math.tan(Math.PI / 4 + (latDeg * Math.PI) / 360));
const latFromMercY = (y: number) => ((2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180) / Math.PI;

function routeMask(
  lines: [number, number][][],
  W: number,
  H: number,
  west: number,
  east: number,
  yN: number,
  yS: number,
  strokePx: number,
  blurPx: number,
): Float32Array {
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const c = cv.getContext('2d')!;
  c.strokeStyle = '#fff';
  c.lineWidth = strokePx;
  c.lineJoin = 'round';
  c.lineCap = 'round';
  for (const line of lines) {
    c.beginPath();
    line.forEach(([lng, lat], k) => {
      const x = ((lng - west) / (east - west)) * W;
      const y = ((yN - mercY(lat)) / (yN - yS)) * H;
      if (k === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    });
    c.stroke();
  }
  const data = c.getImageData(0, 0, W, H).data;
  const a = new Float32Array(W * H);
  for (let i = 0; i < a.length; i++) a[i] = data[i * 4 + 3] / 255;
  makeBlur(W, H)(a, Math.max(1, Math.round(blurPx)), 3);
  for (let i = 0; i < a.length; i++) a[i] = smooth(Math.min(1, a[i] / 0.55));
  return a;
}

/** In-place separable box blur; several passes approximate a Gaussian. */
function makeBlur(W: number, H: number) {
  const tmp = new Float32Array(W * H);
  return (a: Float32Array, r: number, passes: number) => {
    const clampX = (x: number) => (x < 0 ? 0 : x >= W ? W - 1 : x);
    const clampY = (y: number) => (y < 0 ? 0 : y >= H ? H - 1 : y);
    const n = 2 * r + 1;
    for (let pass = 0; pass < passes; pass++) {
      for (let y = 0; y < H; y++) {
        const row = y * W;
        let sum = 0;
        for (let x = -r; x <= r; x++) sum += a[row + clampX(x)];
        for (let x = 0; x < W; x++) {
          tmp[row + x] = sum / n;
          sum += a[row + clampX(x + r + 1)] - a[row + clampX(x - r)];
        }
      }
      for (let x = 0; x < W; x++) {
        let sum = 0;
        for (let y = -r; y <= r; y++) sum += tmp[clampY(y) * W + x];
        for (let y = 0; y < H; y++) {
          a[y * W + x] = sum / n;
          sum += tmp[clampY(y + r + 1) * W + x] - tmp[clampY(y - r) * W + x];
        }
      }
    }
  };
}

export type HeatField = {
  canvas: HTMLCanvasElement;
  /** Corner coordinates for a MapLibre canvas/image source: NW, NE, SE, SW as [lng, lat]. */
  coordinates: [[number, number], [number, number], [number, number], [number, number]];
  /** Paint the field for a (fractional) hour after departure. */
  draw: (hour: number) => void;
  /** Index into heatmap.cells for the cell under a coordinate, or -1. */
  cellAt: (lng: number, lat: number) => number;
};

export function createHeatField(hm: Heatmap, routeLines: [number, number][][]): HeatField {
  const size = hm.cell_deg;
  const n = hm.cells.length;
  const ci = new Int32Array(n);
  const cj = new Int32Array(n);
  let i0 = Infinity, i1 = -Infinity, j0 = Infinity, j1 = -Infinity;
  for (let k = 0; k < n; k++) {
    const j = Math.round(hm.cells[k][0] / size);
    const i = Math.round(hm.cells[k][1] / size);
    cj[k] = j;
    ci[k] = i;
    if (i < i0) i0 = i;
    if (i > i1) i1 = i;
    if (j < j0) j0 = j;
    if (j > j1) j1 = j;
  }
  const rows = i1 - i0 + 1;
  const cols = j1 - j0 + 1;
  const grid = new Int32Array(rows * cols).fill(-1);
  for (let k = 0; k < n; k++) grid[(ci[k] - i0) * cols + (cj[k] - j0)] = k;

  const west = j0 * size;
  const east = (j1 + 1) * size;
  const south = i0 * size;
  const north = (i1 + 1) * size;
  const yN = mercY(north);
  const yS = mercY(south);
  const aspect = (yN - yS) / (((east - west) * Math.PI) / 180);

  let W = Math.max(180, Math.min(380, cols * 26));
  let H = Math.round(W * aspect);
  if (H > 460) {
    W = Math.round((W * 460) / H);
    H = 460;
  }
  H = Math.max(60, H);

  // Per-pixel: which 4 cells to blend and with what weights (computed once).
  const P = W * H;
  const idx = new Int32Array(P * 4);
  const wts = new Float32Array(P * 4);
  const at = (r: number, c: number) => (r < 0 || c < 0 || r >= rows || c >= cols ? -1 : grid[r * cols + c]);
  for (let py = 0; py < H; py++) {
    const lat = latFromMercY(yN - ((py + 0.5) / H) * (yN - yS));
    const gy = (lat - south) / size - 0.5;
    const r0 = Math.floor(gy);
    const fy = gy - r0;
    for (let px = 0; px < W; px++) {
      const lng = west + ((px + 0.5) / W) * (east - west);
      const gx = (lng - west) / size - 0.5;
      const c0 = Math.floor(gx);
      const fx = gx - c0;
      const o = (py * W + px) * 4;
      idx[o] = at(r0, c0);
      idx[o + 1] = at(r0, c0 + 1);
      idx[o + 2] = at(r0 + 1, c0);
      idx[o + 3] = at(r0 + 1, c0 + 1);
      wts[o] = (1 - fx) * (1 - fy);
      wts[o + 1] = fx * (1 - fy);
      wts[o + 2] = (1 - fx) * fy;
      wts[o + 3] = fx * fy;
    }
  }

  // Soft footprint around the routes, so the field's outline follows the roads
  // instead of the grid's straight edges: stroke the routes thick, then blur.
  const mask = routeMask(routeLines, W, H, west, east, yN, yS, (W / cols) * 1.8, (W / cols) * 0.8);

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(W, H);
  const num = new Float32Array(P);
  const den = new Float32Array(P);
  const blur = makeBlur(W, H);
  const blurR = Math.max(1, Math.round((W / cols) * 0.7));
  const val = new Float32Array(n);
  const ok = new Uint8Array(n);

  const draw = (hour: number) => {
    const h = Math.max(0, Math.min(hm.hours, hour));
    const h0 = Math.floor(h);
    const h1 = Math.min(hm.hours, h0 + 1);
    const f = h - h0;
    for (let k = 0; k < n; k++) {
      const a = hm.levels[k][h0];
      const b = hm.levels[k][h1];
      if (a < 0 || b < 0) {
        ok[k] = 0;
      } else {
        ok[k] = 1;
        val[k] = a + (b - a) * f;
      }
    }
    for (let p = 0; p < P; p++) {
      const o = p * 4;
      let sw = 0;
      let sv = 0;
      for (let q = 0; q < 4; q++) {
        const c = idx[o + q];
        if (c >= 0 && ok[c]) {
          const w = wts[o + q];
          sw += w;
          sv += w * val[c];
        }
      }
      den[p] = sw;
      num[p] = sv;
    }
    // Blur value and coverage separately so empty areas don't drag colours toward zero.
    blur(num, blurR, 2);
    blur(den, blurR, 2);
    const px = img.data;
    for (let p = 0; p < P; p++) {
      const d = den[p];
      if (d < 0.02) {
        px[p * 4 + 3] = 0;
        continue;
      }
      const v = num[p] / d;
      const col = LUT[Math.min(LUT_SIZE - 1, Math.max(0, Math.round((v / 4) * (LUT_SIZE - 1))))];
      // Quiet where it's fine, strong where it isn't; edges of the corridor fade out.
      const alpha = mask[p] * smooth(Math.min(1, d)) * (0.12 + 0.55 * Math.min(1, v / 3.2));
      const o = p * 4;
      px[o] = col[0];
      px[o + 1] = col[1];
      px[o + 2] = col[2];
      px[o + 3] = Math.round(alpha * 255);
    }
    ctx.putImageData(img, 0, 0);
  };

  const cellAt = (lng: number, lat: number) => {
    const j = Math.floor(lng / size) - j0;
    const i = Math.floor(lat / size) - i0;
    return i < 0 || j < 0 || i >= rows || j >= cols ? -1 : grid[i * cols + j];
  };

  return {
    canvas,
    coordinates: [[west, north], [east, north], [east, south], [west, south]],
    draw,
    cellAt,
  };
}
