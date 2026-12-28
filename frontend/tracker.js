// Tap-to-track, in source image coordinates. No network, canvas or model dependencies.
(function () {
  'use strict';

  const GRID = 16;
  const COUNT = GRID * GRID;
  const MIN_SIDE = 14;
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));

  // A summed-area table makes each template sample a small box average, even on zoom.
  function integrate({ data, width, height }, sums) {
    let i = 0;
    const stride = width + 1;
    for (let y = 1; y <= height; y++) {
      let row = 0;
      let p = y * stride + 1;
      for (let x = 0; x < width; x++, p++, i += 4) {
        row += (77 * data[i] + 150 * data[i + 1] + 29 * data[i + 2]) >> 8;
        sums[p] = sums[p - stride] + row;
      }
    }
  }

  function layout(w, h, stride) {
    const dx = Math.max(1, Math.round(w / GRID));
    const dy = Math.max(1, Math.round(h / GRID));
    const offsets = new Int32Array(COUNT);
    for (let i = 0; i < COUNT; i++) {
      const u = ((i % GRID) + 0.5) / GRID;
      const v = (Math.floor(i / GRID) + 0.5) / GRID;
      offsets[i] = Math.round(u * w - dx / 2) + stride * Math.round(v * h - dy / 2);
    }
    return { w, h, dx, dy: dy * stride, area: dx * dy, offsets };
  }

  // Score by zero-mean normalized cross-correlation. Initial reference never changes.
  // The slow second template can accommodate mild viewpoint and lighting changes.
  function correlate(table, pos, grid, reference, output) {
    const { dx, dy, offsets, area } = grid;
    let sum = 0,
      squares = 0,
      dot = 0;
    for (let i = 0; i < COUNT; i++) {
      const p = pos + offsets[i];
      const value = table[p] - table[p + dx] - table[p + dy] + table[p + dx + dy];
      sum += value;
      squares += value * value;
      dot += value * reference[i];
      if (output) output[i] = value;
    }
    const variance = squares / COUNT - (sum / COUNT) ** 2;
    if (variance < (4 * area) ** 2) return -1;
    const sd = Math.sqrt(variance);
    if (output) {
      const mean = sum / COUNT;
      for (let i = 0; i < COUNT; i++) output[i] = (output[i] - mean) / sd;
    }
    return dot / (COUNT * sd);
  }

  class WatchTracker {
    constructor() {
      this.box = { x: 0, y: 0, w: 0, h: 0 };
      this.lost = true;
    }

    result(confidence = 0) {
      return { box: { ...this.box }, confidence: clamp(confidence, 0, 1), lost: this.lost };
    }

    start(frame, box) {
      this.lost = true;
      this.box = { x: 0, y: 0, w: 0, h: 0 };
      if (!frame?.data || !box) return this.result();
      const { width, height } = frame;
      if (![box.x, box.y, box.w, box.h].every(Number.isFinite)) return this.result();
      const left = clamp(Math.round(box.x * width), 0, width);
      const top = clamp(Math.round(box.y * height), 0, height);
      const w = clamp(Math.round((box.x + box.w) * width), left, width) - left;
      const h = clamp(Math.round((box.y + box.h) * height), top, height) - top;
      this.box = { x: left / width, y: top / height, w: w / width, h: h / height };
      if (Math.min(w, h) < MIN_SIDE) return this.result();
      this.width = width;
      this.height = height;
      this.stride = width + 1;
      this.sums = new Float64Array(this.stride * (height + 1));
      this.anchor = new Float32Array(COUNT);
      this.reference = new Float32Array(COUNT);
      this.patch = new Float32Array(COUNT);
      this.x = left + w / 2;
      this.y = top + h / 2;
      this.vx = this.vy = 0;
      this.baseWidth = this.w = w;
      this.baseHeight = this.h = h;
      integrate(frame, this.sums);
      const g = layout(w, h, this.stride);
      const pos = left + top * this.stride;
      if (correlate(this.sums, pos, g, this.anchor, this.patch) < 0) {
        return this.result();
      }
      this.anchor.set(this.patch);
      this.reference.set(this.patch);
      this.lost = false;
      return this.result(1);
    }

    update(frame) {
      if (this.lost || !frame?.data || frame.width !== this.width || frame.height !== this.height) {
        this.lost = true;
        return this.result();
      }
      integrate(frame, this.sums);
      const side = Math.min(this.w, this.h);
      const radius = clamp(Math.round(side * 0.42), 19, 46);
      const step = clamp(Math.floor(side / 20), 1, 5);
      const px = this.x + this.vx,
        py = this.y + this.vy;
      const peaks = [];
      // Use integer top-left coordinates. Cell offsets relative to the box origin
      // ensure a fully visible ROI, including for odd-sized boxes at frame edges.
      const search = (scale, cx, cy, span, inc, collect) => {
        const w = Math.round(scale * this.baseWidth),
          h = Math.round(scale * this.baseHeight);
        if (Math.min(w, h) < MIN_SIDE || w > this.width || h > this.height) return;
        const grid = layout(w, h, this.stride);
        const sx = Math.round(cx - w / 2),
          sy = Math.round(cy - h / 2);
        const sizeCost = 0.14 * Math.abs(Math.log(w / this.w));
        for (let j = -span; j <= span; j += inc) {
          const top = sy + j;
          if (top < 0 || top + h > this.height) continue;
          const y = top + h / 2;
          for (let i = -span; i <= span; i += inc) {
            const left = sx + i;
            if (left < 0 || left + w > this.width) continue;
            const x = left + w / 2;
            const score = correlate(this.sums, left + top * this.stride, grid, this.reference);
            if (score < 0.36) continue;
            const distance2 = (x - px) ** 2 + (y - py) ** 2;
            const rank = score - sizeCost - (0.11 * distance2) / (radius * radius);
            collect(x, y, grid, score, rank);
          }
        }
      };

      const span = Math.ceil(radius / step) * step;
      const scale = this.w / this.baseWidth;
      let best = null;
      for (const ratio of [1, 0.9, 1.1, 0.8, 1.2]) {
        search(scale * ratio, px, py, span, step, (x, y, g, score, rank) => {
          if (!best || rank > best.rank) best = { x, y, g, score, rank };
          if (score > 0.55) peaks.push({ x, y, g, score, rank });
        });
      }

      // Refine the two strongest *spatially distinct* matches. A tie between
      // nearby watches is safer to resolve by asking the user to tap again.
      const refine = (peak) => {
        let winner = peak;
        for (const factor of [1, 0.97, 1.03, 0.94, 1.06]) {
          search(
            (peak.g.w / this.baseWidth) * factor,
            peak.x,
            peak.y,
            step,
            1,
            (x, y, g, score, rank) => {
              if (rank > winner.rank) winner = { x, y, g, score, rank };
            },
          );
        }
        return winner;
      };
      if (best) best = refine(best);
      let runner = null;
      for (const p of peaks) {
        if ((p.x - best.x) ** 2 + (p.y - best.y) ** 2 < (side * 0.55) ** 2) continue;
        if (!runner || p.rank > runner.rank) runner = p;
      }
      if (runner) {
        runner = refine(runner);
        if (runner.rank > best.rank) [best, runner] = [runner, best];
      }
      if (!best || best.score < 0.59 || (runner && best.rank - runner.rank < 0.048)) {
        this.lost = true;
        return this.result();
      }

      const { x, y, g, score } = best;
      const pos = x - g.w / 2 + (y - g.h / 2) * this.stride;
      const original = correlate(this.sums, pos, g, this.anchor, this.patch);
      // Reject a match supported by only a small, still-visible fragment.
      let inliers = 0;
      for (let i = 0; i < COUNT; i++) {
        if (Math.abs(this.patch[i] - this.anchor[i]) < 1.25) inliers++;
      }
      if (original < 0.48 || inliers < COUNT * 0.75) {
        this.lost = true;
        return this.result();
      }
      if (score > 0.77 && original > 0.68) {
        // Blend once per frame, keeping at least 65% of the original reference.
        for (let i = 0; i < COUNT; i++) {
          const target = 0.65 * this.anchor[i] + 0.35 * this.patch[i];
          this.reference[i] += 0.14 * (target - this.reference[i]);
        }
      }
      this.vx = clamp(0.45 * (x - this.x) + 0.3 * this.vx, -radius / 2, radius / 2);
      this.vy = clamp(0.45 * (y - this.y) + 0.3 * this.vy, -radius / 2, radius / 2);
      this.x = x;
      this.y = y;
      this.w = g.w;
      this.h = g.h;
      this.box = {
        x: (x - g.w / 2) / this.width,
        y: (y - g.h / 2) / this.height,
        w: g.w / this.width,
        h: g.h / this.height,
      };
      return this.result(score);
    }
  }

  if (typeof window !== 'undefined') window.WatchTracker = WatchTracker;
  if (typeof module !== 'undefined' && module.exports) module.exports = WatchTracker;
})();
