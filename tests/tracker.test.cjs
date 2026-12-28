'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const WatchTracker = require('../frontend/tracker.js');

const width = 288,
  height = 212;
function box(cx, cy, size) {
  return { x: (cx - size / 2) / width, y: (cy - size / 2) / height, w: size / width, h: size / height };
}

function frame(dials = [], brightness = 0) {
  const data = new Uint8ClampedArray(4 * width * height);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = data[i + 1] = data[i + 2] = 36 + brightness;
    data[i + 3] = 255;
  }
  for (const [cx, cy, size, variant = 0] of dials) {
    for (let y = Math.max(0, cy - size / 2); y < Math.min(height, cy + size / 2); y++) {
      for (let x = Math.max(0, cx - size / 2); x < Math.min(width, cx + size / 2); x++) {
        const u = (2 * (x + 0.5 - cx)) / size;
        const v = (2 * (y + 0.5 - cy)) / size;
        const r = Math.hypot(u, v);
        if (r > 1) continue;
        const marker = r > 0.65 && Math.cos(12 * Math.atan2(v, u)) > 0.73;
        const hand = (Math.abs(u) < 0.08 && v < 0) || (Math.abs(v - 0.5 * u) < 0.09 && u > 0);
        let shade = r > 0.9 ? 170 : marker || hand ? 222 : 59;
        if (variant) shade = 255 - shade;
        const i = (x + y * width) * 4;
        data[i] = data[i + 1] = data[i + 2] = shade + brightness;
      }
    }
  }
  return { data, width, height };
}

function check(result, x, y, size) {
  assert.equal(result.lost, false);
  assert.ok(result.confidence > 0.5 && result.confidence <= 1);
  const b = result.box;
  assert.ok(Math.abs((b.x + b.w / 2) * width - x) < 2);
  assert.ok(Math.abs((b.y + b.h / 2) * height - y) < 2);
  assert.ok(Math.abs(b.w * width - size) <= Math.max(2, size * 0.05));
  assert.ok(Math.abs(b.h * height - size) <= Math.max(2, size * 0.05));
}

test('follows translation and remains stable after an exposure change', () => {
  const t = new WatchTracker();
  const original = [98, 84, 64];
  check(t.start(frame([original]), box(...original)), ...original);
  const moved = [115, 91, 64];
  const image = frame([moved], 25);
  for (let i = 0; i < 4; i++) check(t.update(image), ...moved);
});

test('follows an approaching and receding dial with simultaneous motion', () => {
  const t = new WatchTracker();
  const start = [108, 110, 60];
  t.start(frame([start]), box(...start));
  for (const d of [
    [113, 109, 68],
    [120, 111, 78],
    [121, 112, 90],
    [119, 114, 82],
    [111, 110, 68],
  ]) {
    check(t.update(frame([d])), ...d);
  }
});

test('does not jump to a different patterned object at the last position', () => {
  const t = new WatchTracker();
  t.start(frame([[90, 90, 18]]), box(90, 90, 18));
  check(
    t.update(
      frame([
        [90, 90, 18, 1],
        [108, 90, 18],
      ]),
    ),
    108,
    90,
    18,
  );
});

test('two equally plausible targets trigger reselection', () => {
  const t = new WatchTracker();
  t.start(frame([[90, 90, 20]]), box(90, 90, 20));
  assert.equal(
    t.update(
      frame([
        [78, 90, 20],
        [102, 90, 20],
      ]),
    ).lost,
    true,
  );
});

test('loss latches on full occlusion, an explicit new selection restarts', () => {
  const t = new WatchTracker();
  const dial = frame([[80, 78, 50]]);
  const selected = t.start(dial, box(80, 78, 50));
  const lost = t.update(frame());
  assert.equal(lost.lost, true);
  assert.equal(lost.confidence, 0);
  assert.deepEqual(lost.box, selected.box);
  assert.equal(t.update(dial).lost, true);
  check(t.start(dial, selected.box), 80, 78, 50);
  assert.equal(t.update({ ...dial, width: width - 1 }).lost, true);
});

test('rejects textureless and undersized targets, handles an odd-sized edge ROI', () => {
  const t = new WatchTracker();
  assert.equal(t.update(frame()).lost, true);
  assert.equal(t.start(frame(), box(80, 80, 60)).lost, true);
  assert.equal(t.start(frame([[65, 65, 10]]), box(65, 65, 10)).lost, true);
  const dial = [width - 17.5, height - 17.5, 35];
  check(t.start(frame([dial]), box(...dial)), ...dial);
  check(t.update(frame([dial])), ...dial);
});

test('rejects severe partial occlusion rather than shrinking onto the visible fragment', () => {
  const t = new WatchTracker();
  const image = frame([[140, 105, 80]]);
  t.start(image, box(140, 105, 80));
  for (let y = 65; y < 145; y++) {
    const offset = (y * width + 100) * 4;
    image.data.fill(30, offset, offset + 60 * 4);
  }
  assert.equal(t.update(image).lost, true);
});

test('a fast move out of the local search does not lock on to a distant copy', () => {
  const t = new WatchTracker();
  t.start(frame([[60, 74, 60]]), box(60, 74, 60));
  assert.equal(t.update(frame([[199, 74, 60]])).lost, true);
});
