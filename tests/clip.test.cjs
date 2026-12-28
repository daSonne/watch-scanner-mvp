'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { join } = require('node:path');
const findDials = require('../frontend/dials.js');
const WatchTracker = require('../frontend/tracker.js');

test('a selected dial stays locked during the tray pan and releases at the left edge', (t) => {
  const width = 180,
    height = 320,
    fps = 12;
  const bytes = width * height * 4;
  const frames = 5 * fps;
  const clip = join(__dirname, '..', 'sample_clips', 'tray_watches_red.mp4');
  const decoded = spawnSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      clip,
      '-vf',
      `fps=${fps},scale=${width}:${height}`,
      '-frames:v',
      String(frames),
      '-pix_fmt',
      'rgba',
      '-f',
      'rawvideo',
      'pipe:1',
    ],
    { maxBuffer: bytes * (frames + 1), timeout: 30000 },
  );
  if (decoded.error?.code === 'ENOENT') return t.skip('FFmpeg is unavailable');
  assert.equal(decoded.status, 0, decoded.error?.message || decoded.stderr.toString());
  assert.equal(decoded.stdout.length, frames * bytes);

  const frame = (i) => ({ width, height, data: decoded.stdout.subarray(i * bytes, (i + 1) * bytes) });
  const cx = (b) => width * (b.x + b.w / 2);
  const cy = (b) => height * (b.y + b.h / 2);
  const distance = (b, x, y) => Math.hypot(cx(b) - x, cy(b) - y);
  const first = frame(0);
  const selected = findDials(first).find((b) => distance(b, 103, 137) < 5);
  assert.ok(selected, 'Expected a selectable watch near the center of the tray');

  // Reference positions of the same physical dial, one second apart. Do not
  // redetect it during tracking, since the order of the detections changes.
  const positions = [
    [103, 137],
    [82, 140],
    [59, 144],
    [41, 147],
    [25, 157],
  ];
  const tracker = new WatchTracker();
  const start = tracker.start(first, selected);
  assert.equal(start.lost, false);
  let last = start.box;
  for (let i = 1; i <= 4 * fps; i++) {
    const result = tracker.update(frame(i));
    assert.equal(result.lost, false, `Lost a visible dial at frame ${i}`);
    assert.ok(distance(result.box, cx(last), cy(last)) < 8, `Jump at frame ${i}`);
    if (i % fps === 0) {
      assert.ok(distance(result.box, ...positions[i / fps]) < 5, `Wrong dial at frame ${i}`);
    }
    last = result.box;
  }
  assert.ok(cx(start.box) - cx(last) > 70, 'The tracking box should follow the moving watch');

  // The selected watch moves out of view while other dials remain on screen.
  let result;
  for (let i = 4 * fps + 1; i < frames; i++) {
    result = tracker.update(frame(i));
    assert.ok(cx(result.box) < 30, `Switched to another watch at frame ${i}`);
  }
  assert.equal(result.lost, true, 'A clipped target should require reselection');
});
