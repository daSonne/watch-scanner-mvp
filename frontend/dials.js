/* Local circular dial suggestions, for small (~320px long edge) camera frames.
 * A ring score measures edge support only. It cannot identify a watch or a price.
 */
(function () {
  'use strict';

  // Sample the outline and its outward normal. A tilted dial projects to an ellipse.
  const sectors = 44;
  // Small rings are often buckles or dial markings. Decline to guess below
  // ~28 pixels across at the working resolution. The 1px margin helps voting.
  const minRadius = 14;
  function makeShape(sx, sy) {
    const rays = [];
    for (let i = 0; i < sectors; i++) {
      const a = (2 * Math.PI * i) / sectors;
      const x = Math.cos(a),
        y = Math.sin(a);
      const n = Math.hypot(x / sx, y / sy);
      rays.push({ x: x * sx, y: y * sy, nx: x / sx / n, ny: y / sy / n });
    }
    return { sx, sy, rays };
  }
  const shapes = [makeShape(1, 1), makeShape(1, 0.68), makeShape(0.68, 1)];

  function gradients({ data, width: w, height: h }) {
    const size = w * h;
    const gray = new Uint8Array(size);
    const gx = new Float32Array(size),
      gy = new Float32Array(size);
    const edges = [];
    for (let i = 0; i < size; i++) {
      const p = i * 4;
      gray[i] = (77 * data[p] + 150 * data[p + 1] + 29 * data[p + 2]) >> 8;
    }
    // Sobel gradients, retaining direction but capping the strength of bright edges.
    for (let y = 1; y < h - 1; y++) {
      for (let i = y * w + 1; i < (y + 1) * w - 1; i++) {
        const a = gray[i + w + 1] - gray[i - w - 1];
        const b = gray[i - w + 1] - gray[i + w - 1];
        const dx = a + b + 2 * (gray[i + 1] - gray[i - 1]);
        const dy = a - b + 2 * (gray[i + w] - gray[i - w]);
        const length = Math.sqrt(dx * dx + dy * dy);
        if (length < 52) continue;
        gx[i] = dx / Math.max(130, length);
        gy[i] = dy / Math.max(130, length);
        if (length >= 100) edges.push(i);
      }
    }
    return { gx, gy, edges, w, h };
  }

  // Cast votes along both gradient directions. A coarser accumulator tolerates
  // small errors in the angle and avoids storing a full 3D Hough volume.
  function centers({ gx, gy, edges, w, h }, { sx, sy }, minR, maxR) {
    const step = Math.max(2, Math.round(minR / 6));
    const cols = Math.ceil(w / step),
      rows = Math.ceil(h / step);
    const votes = new Uint32Array(cols * rows);
    // Keep the cost bounded in cluttered scenes.
    const stride = Math.max(1, Math.ceil(edges.length / 8000));
    for (let e = 0; e < edges.length; e += stride) {
      const i = edges[e];
      const x = i % w,
        y = (i / w) | 0;
      const ax = gx[i] * sx,
        ay = gy[i] * sy;
      const n = Math.sqrt(ax * ax + ay * ay);
      const dx = (ax * sx) / n,
        dy = (ay * sy) / n;
      for (let r = minR; r <= maxR; r += step) {
        const u = r * dx,
          v = r * dy;
        if (x + u >= 0 && x + u < w && y + v >= 0 && y + v < h) {
          votes[(((y + v) / step) | 0) * cols + (((x + u) / step) | 0)]++;
        }
        if (x - u >= 0 && x - u < w && y - v >= 0 && y - v < h) {
          votes[(((y - v) / step) | 0) * cols + (((x - u) / step) | 0)]++;
        }
      }
    }

    const peaks = [];
    for (let row = 1; row < rows - 1; row++) {
      for (let col = 1; col < cols - 1; col++) {
        const i = row * cols + col,
          count = votes[i];
        if (
          count < 12 ||
          count <= votes[i - 1] ||
          count < votes[i + 1] ||
          count < votes[i - cols] ||
          count < votes[i + cols] ||
          count < votes[i - cols - 1] ||
          count < votes[i - cols + 1] ||
          count < votes[i + cols - 1] ||
          count < votes[i + cols + 1]
        )
          continue;
        peaks.push({ x: (col + 0.5) * step, y: (row + 0.5) * step, count });
      }
    }
    return peaks.sort((a, b) => b.count - a.count).slice(0, 18);
  }

  // Look for a consistent contrast direction around the rim. Disconnected
  // highlights, strap edges and corners should not by themselves form a dial.
  function support({ gx, gy, w }, { rays }, x, y, radius) {
    let light = 0,
      dark = 0;
    const tolerance = Math.max(1, radius * 0.06);
    for (const ray of rays) {
      let lo = 0,
        hi = 0;
      for (let k = -1; k <= 1; k++) {
        const r = radius + tolerance * k;
        const i = Math.round(y + r * ray.y) * w + Math.round(x + r * ray.x);
        const dot = gx[i] * ray.nx + gy[i] * ray.ny;
        if (dot < lo) lo = dot;
        if (dot > hi) hi = dot;
      }
      light += Math.max(0, (hi - 0.8) * 5);
      dark += Math.max(0, (-lo - 0.8) * 5);
    }
    const combined = Math.max(light, dark) + 0.25 * Math.min(light, dark);
    return Math.min(1, combined / (sectors * 1.25));
  }

  function findDials(frame) {
    const { width: w, height: h, data } = frame || {};
    if (
      !Number.isInteger(w) ||
      !Number.isInteger(h) ||
      Math.min(w, h) < 20 ||
      !data ||
      data.length !== w * h * 4
    )
      return [];
    const field = gradients(frame);
    // A frame dominated by noise has unreliable local gradients. Reject it early.
    if (field.edges.length < 20 || field.edges.length > w * h * 0.65) return [];
    const candidates = [];
    const limit = Math.min(w, h) * 0.45;
    for (const shape of shapes) {
      for (let minR = minRadius - 1; minR <= limit; minR *= 2) {
        const maxR = Math.min(minR * 2, limit);
        for (const { x, y } of centers(field, shape, minR, maxR)) {
          const room = Math.min(Math.min(x, w - 1 - x) / shape.sx, Math.min(y, h - 1 - y) / shape.sy);
          const step = Math.max(1, Math.floor(minR / 16));
          let score = 0,
            radius = 0;
          for (let r = minR; r <= maxR && r + Math.max(1, r * 0.06) <= room; r += step) {
            const value = support(field, shape, x, y, r);
            if (value > score) {
              score = value;
              radius = r;
            }
          }
          if (score < 0.36) continue;
          // Refine the coarse cell around the best radius.
          let cx = x,
            cy = y;
          const d = Math.max(1.5, radius * 0.065);
          if (score < 0.65 && radius + 2 * d <= room) {
            for (let dy = -1; dy <= 1; dy++) {
              for (let dx = -1; dx <= 1; dx++) {
                if (!dx && !dy) continue;
                const px = x + dx * d * shape.sx,
                  py = y + dy * d * shape.sy;
                const value = support(field, shape, px, py, radius);
                if (value > score) {
                  score = value;
                  cx = px;
                  cy = py;
                }
              }
            }
          }
          if (score > 0.55 && radius >= minRadius) {
            candidates.push({ x: cx, y: cy, radius, shape, score });
          }
        }
      }
    }
    // Keep the strongest concentric ring only. Return normalized top-left boxes.
    const kept = [];
    for (const c of candidates.sort((a, b) => b.score - a.score)) {
      if (kept.some((k) => Math.hypot(k.x - c.x, k.y - c.y) < Math.max(k.radius, c.radius))) continue;
      kept.push(c);
      if (kept.length === 6) break;
    }
    return kept.map(({ x, y, radius, shape, score }) => {
      const rx = radius * shape.sx * 1.2,
        ry = radius * shape.sy * 1.2;
      const left = Math.max(0, x - rx),
        top = Math.max(0, y - ry);
      return {
        x: left / w,
        y: top / h,
        w: (Math.min(w, x + rx) - left) / w,
        h: (Math.min(h, y + ry) - top) / h,
        score,
      };
    });
  }

  if (typeof self !== 'undefined') self.findDials = findDials;
  if (typeof module !== 'undefined' && module.exports) module.exports = findDials;
})();
