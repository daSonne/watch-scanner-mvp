'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { existsSync } = require('node:fs');
const { join } = require('node:path');
const findDials = require('../frontend/dials.js');

function frame(pixel, width = 320, height = 180) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const v = pixel(i % width, Math.floor(i / width));
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  return { width, height, data };
}

function isNear(box, x, y, width = 320, height = 180) {
  return Math.hypot((box.x + box.w / 2) * width - x, (box.y + box.h / 2) * height - y) < 6;
}

test('rejects malformed, uniform, stripe, square, and noisy inputs', () => {
  let seed = 704;
  const samples = [
    null,
    { width: 320, height: 180, data: new Uint8Array(16) },
    frame(() => 255),
    frame((x) => (x % 16 < 7 ? 30 : 200)),
    frame((x, y) => (Math.abs(x - 133) < 23 && Math.abs(y - 78) < 23 ? 215 : 25)),
    frame(() => {
      seed = (seed * 16807) % 2147483647;
      return (seed / 2147483647) * 255;
    }),
  ];
  for (const sample of samples) assert.deepEqual(findDials(sample), []);
});

test('locates a circle and a tilted dial independently', () => {
  const img = frame((x, y) =>
    Math.hypot(x - 68, y - 77) < 30 || Math.hypot(x - 245, (y - 103) / 0.68) < 26 ? 200 : 30,
  );
  const boxes = findDials(img);
  assert.equal(boxes.length, 2);
  assert.ok(boxes.some((b) => isNear(b, 68, 77) && b.w * img.width > 55));
  assert.ok(boxes.some((b) => isNear(b, 245, 103) && b.w * img.width > b.h * img.height));
});

test('accepts a dark dial and collapses opposite edges of a ring to one box', () => {
  const disk = frame((x, y) => (Math.hypot(x - 112, y - 85) < 16 ? 10 : 240));
  assert.ok(findDials(disk).some((b) => isNear(b, 112, 85)));
  const ring = frame((x, y) => (Math.abs(Math.hypot(x - 130, y - 90) - 38) < 2 ? 220 : 20));
  const boxes = findDials(ring);
  assert.equal(boxes.length, 1);
  assert.ok(isNear(boxes[0], 130, 90));
});

test('limits crowded trays to six ranked boxes in normalized image coordinates', () => {
  const img = frame((x, y) => (Math.hypot((x % 68) - 34, (y % 57) - 28) < 20 ? 220 : 30));
  const boxes = findDials(img);
  assert.equal(boxes.length, 6);
  let previous = 1;
  for (const { x, y, w, h, score } of boxes) {
    assert.ok(w > 0 && h > 0 && x >= 0 && y >= 0 && x + w <= 1 && y + h <= 1);
    assert.ok(score > 0 && score <= previous);
    previous = score;
  }
});

test('sample tray video contains dial candidates at the three visible central watches', (t) => {
  const clip = join(__dirname, '..', 'sample_clips', 'tray_watches_red.mp4');
  if (!existsSync(clip)) return t.skip('Optional sample video unavailable');
  const decoded = spawnSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      clip,
      '-vf',
      'fps=3,scale=180:320',
      '-frames:v',
      '1',
      '-pix_fmt',
      'rgba',
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    { timeout: 15000 },
  );
  if (decoded.error?.code === 'ENOENT') return t.skip('Optional FFmpeg unavailable');
  assert.equal(decoded.status, 0, decoded.error?.message || decoded.stderr.toString());
  const boxes = findDials({ width: 180, height: 320, data: decoded.stdout });
  for (const [x, y] of [
    [54, 154],
    [101, 138],
    [141, 122],
  ]) {
    assert.ok(
      boxes.some((b) => isNear(b, x, y, 180, 320)),
      'Expected dial near ' + [x, y],
    );
  }
});
