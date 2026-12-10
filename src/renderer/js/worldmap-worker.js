// worldmap-worker.js — Off-main-thread tile rasterizer for World Map 2.0 (v13.0.0 Pillar 2)
// Rasterizes biome / surface / hillshade relief tiles into RGBA pixel buffers or ImageBitmaps
// inside a Web Worker so panning & zooming multi-GB worlds stays locked at 60fps.

function hexToRgb(hex) {
  const h = String(hex || '#3a5a40').replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map(c => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rasterizeTile({ tilePx = 256, cells = [], showBiomes = true, showHillshade = true }) {
  const buf = new Uint8ClampedArray(tilePx * tilePx * 4);
  for (let i = 0; i < cells.length; i++) {
    const c = cells[i];
    const [r0, g0, b0] = hexToRgb(c.color);
    const shade = showHillshade && typeof c.shade === 'number' ? c.shade : 1.0;
    const r = Math.max(0, Math.min(255, Math.round(r0 * shade)));
    const g = Math.max(0, Math.min(255, Math.round(g0 * shade)));
    const b = Math.max(0, Math.min(255, Math.round(b0 * shade)));
    const a = showBiomes ? (c.alpha ?? 235) : 140;

    const x0 = Math.max(0, Math.floor(c.x));
    const y0 = Math.max(0, Math.floor(c.y));
    const x1 = Math.min(tilePx, Math.ceil(c.x + c.w));
    const y1 = Math.min(tilePx, Math.ceil(c.y + c.h));

    for (let py = y0; py < y1; py++) {
      let idx = (py * tilePx + x0) * 4;
      for (let px = x0; px < x1; px++) {
        buf[idx] = r;
        buf[idx + 1] = g;
        buf[idx + 2] = b;
        buf[idx + 3] = a;
        idx += 4;
      }
    }
  }
  return buf;
}

if (typeof self !== 'undefined' && typeof self.onmessage !== 'undefined') {
  self.onmessage = async (ev) => {
    const msg = ev.data || {};
    const { id, tilePx = 256, cells = [], showBiomes = true, showHillshade = true } = msg;
    try {
      const rgba = rasterizeTile({ tilePx, cells, showBiomes, showHillshade });
      if (typeof OffscreenCanvas !== 'undefined' && typeof ImageData !== 'undefined') {
        const oc = new OffscreenCanvas(tilePx, tilePx);
        const ctx = oc.getContext('2d');
        ctx.putImageData(new ImageData(rgba, tilePx, tilePx), 0, 0);
        const bitmap = oc.transferToImageBitmap();
        self.postMessage({ id, ok: true, bitmap }, [bitmap]);
      } else {
        self.postMessage({ id, ok: true, rgba: rgba.buffer, tilePx }, [rgba.buffer]);
      }
    } catch (err) {
      self.postMessage({ id, ok: false, error: err?.message || 'Worker raster error' });
    }
  };
}
