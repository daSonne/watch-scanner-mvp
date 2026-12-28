// All boxes stay in normalized source coordinates, including when the preview
// crops a landscape camera to cover a portrait screen.
class Viewfinder {
  constructor(onChange, onError, t) {
    this.stage = document.getElementById('stage');
    this.overlay = document.getElementById('overlay');
    this.video = document.getElementById('video');
    this.photo = document.getElementById('photo');
    this.tag = document.getElementById('tag');
    this.priceTag = document.getElementById('priceTag');
    this.status = document.getElementById('tracking');
    this.scratch = document.createElement('canvas');
    this.sample = this.scratch.getContext('2d', { willReadFrequently: true });
    this.pen = this.overlay.getContext('2d');
    this.change = onChange;
    this.error = onError;
    this.t = t;
    this.tracker = new WatchTracker();
    this.epoch = this.generation = 0;
    this.source = 'sample';
    this.canSelect = this.suggest = true;
    this.reduced = matchMedia('(prefers-reduced-motion:reduce)').matches;
    this.facing = 'environment';
    this.clear();
    this.bindPointers();
    this.video.addEventListener('play', () => this.change());
    this.video.addEventListener('pause', () => this.change());
    new ResizeObserver(() => this.paint()).observe(this.overlay);
    try {
      this.worker = new Worker('search-worker.js');
      this.worker.onmessage = ({ data }) => {
        this.pending = false;
        if (data.epoch === this.epoch && !this.box && this.suggest) {
          this.candidates = data.boxes;
          this.paint();
        }
      };
      this.worker.onerror = () => {
        this.worker?.terminate();
        this.worker = null;
        this.pending = false;
      };
    } catch {
      /* Slow, throttled main-thread fallback for restricted browsers. */
    }
    this.loop = this.loop.bind(this);
    this.loop(0);
  }

  clear(lost = false) {
    this.epoch++;
    this.box = this.drag = null;
    this.lost = lost;
    this.candidates = [];
    this.lastTime = -1;
    this.nextSearch = 0;
    this.paint();
  }

  closeMedia() {
    this.generation++;
    this.ready = false;
    this.video.onloadeddata = this.video.onerror = this.video.onresize = null;
    this.video.pause();
    this.video.srcObject?.getTracks().forEach((track) => track.stop());
    this.video.srcObject = null;
    this.video.removeAttribute('src');
    this.video.load();
    this.photo.onload = this.photo.onerror = null;
    this.photo.removeAttribute('src');
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
    this.clear();
  }

  async open(type, file) {
    this.closeMedia();
    const id = this.generation;
    this.source = type;
    this.photo.hidden = type !== 'photo';
    this.video.hidden = !this.photo.hidden;
    this.stage.classList.toggle('cover', type === 'camera');
    this.stage.classList.toggle('sample', type === 'sample');
    this.media = this.photo.hidden ? this.video : this.photo;
    this.change();
    const fail = (message) => {
      if (id !== this.generation) return;
      this.closeMedia();
      this.source = 'off';
      this.error(message);
      this.change();
    };
    const loaded = () => {
      if (id !== this.generation) return;
      const w = this.video.hidden ? this.photo.naturalWidth : this.video.videoWidth;
      const h = this.video.hidden ? this.photo.naturalHeight : this.video.videoHeight;
      if (!w || !h) return;
      if (this.ready && this.width === w && this.height === h) return;
      const wasLocked = !!this.box;
      this.width = w;
      this.height = h;
      this.scratch.width = Math.max(1, Math.round((w * 320) / Math.max(w, h)));
      this.scratch.height = Math.max(1, Math.round((h * 320) / Math.max(w, h)));
      this.ready = true;
      this.clear(wasLocked);
      this.change();
    };
    if (file) this.url = URL.createObjectURL(file);
    if (type === 'photo') {
      this.photo.onload = loaded;
      this.photo.onerror = () => fail(this.t('badFile'));
      this.photo.src = this.url;
      return;
    }
    const video = this.video;
    video.onloadeddata = loaded;
    video.onresize = () => {
      if (video.readyState >= 2) loaded();
    };
    video.onerror = () => fail(this.t('badFile'));
    video.loop = type === 'sample';
    video.muted = true;
    if (type === 'camera') {
      if (!navigator.mediaDevices?.getUserMedia) return fail(this.t('unsupported'));
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: this.facing },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
      } catch {
        return fail(this.t('denied'));
      }
      if (id !== this.generation || document.hidden) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.getVideoTracks()[0].onended = () => fail(this.t('off'));
      video.srcObject = stream;
    } else {
      video.src = this.url || 'sample.mp4';
      video.playbackRate = type === 'sample' ? 0.65 : 1;
      if (this.reduced && type === 'sample') return;
    }
    try {
      await video.play();
    } catch {
      if (type === 'camera') fail(this.t('denied'));
      // A paused local video can still be started from the play button.
    }
  }

  bounds() {
    const sw = this.overlay.clientWidth,
      sh = this.overlay.clientHeight;
    const fill = this.source !== 'photo' && getComputedStyle(this.video).objectFit === 'cover';
    const factor = (fill ? Math.max : Math.min)(sw / this.width, sh / this.height);
    const w = this.width * factor,
      h = this.height * factor;
    return { x: (sw - w) / 2, y: (sh - h) / 2, w, h };
  }

  pixels() {
    const { width: w, height: h } = this.scratch;
    this.sample.drawImage(this.media, 0, 0, w, h);
    return this.sample.getImageData(0, 0, w, h);
  }

  loop(now) {
    requestAnimationFrame(this.loop);
    if (document.hidden || !this.ready) return;
    if (this.busy && !this.reduced) this.paint();
    if (now < (this.nextFrame || 0) || this.drag) return;
    const time = this.source === 'photo' ? 0 : this.video.currentTime;
    if (this.source !== 'photo' && this.video.readyState < 2) return;
    if (time === this.lastTime) return;
    if (this.box) {
      this.nextFrame = now + 52;
      if (time < this.lastTime) {
        // A looping clip jumped to its beginning. Do not jump to another dial.
        this.clear(true);
        this.change();
        return;
      }
      this.lastTime = time;
      const next = this.tracker.update(this.pixels());
      if (next.lost) {
        this.clear(true);
        this.change();
      } else {
        this.box = next.box;
        this.paint();
      }
    } else if (this.suggest && this.canSelect && now >= this.nextSearch && !this.pending) {
      this.lastTime = time;
      this.nextSearch = now + (this.worker ? 280 : 750);
      const frame = this.pixels();
      if (this.worker) {
        this.pending = true;
        this.worker.postMessage({ frame, epoch: this.epoch }, [frame.data.buffer]);
      } else {
        this.candidates = findDials(frame);
        this.paint();
      }
    }
  }

  at(x, y) {
    const nearby = this.candidates.find(
      (b) => Math.abs(b.x + b.w / 2 - x) < b.w * 0.66 && Math.abs(b.y + b.h / 2 - y) < b.h * 0.66,
    );
    if (nearby) return nearby;
    const side = 0.34 * Math.min(this.width, this.height);
    const w = side / this.width,
      h = side / this.height;
    return {
      x: Math.max(0, Math.min(1 - w, x - w / 2)),
      y: Math.max(0, Math.min(1 - h, y - h / 2)),
      w,
      h,
    };
  }

  select(box) {
    if (!this.ready || !this.canSelect || (this.source !== 'photo' && this.video.readyState < 2))
      return;
    this.clear();
    const result = this.tracker.start(this.pixels(), box);
    this.box = result.lost ? null : result.box;
    this.lost = result.lost;
    this.error(result.lost ? this.t('weak') : '');
    this.lastTime = this.source === 'photo' ? 0 : this.video.currentTime;
    this.change();
    this.paint();
  }

  bindPointers() {
    const canvas = this.overlay;
    const point = (e) => {
      const rect = canvas.getBoundingClientRect(),
        b = this.bounds();
      return { x: (e.clientX - rect.left - b.x) / b.w, y: (e.clientY - rect.top - b.y) / b.h };
    };
    canvas.onpointerdown = (e) => {
      if (
        !e.isPrimary ||
        !this.ready ||
        !this.canSelect ||
        (this.source !== 'photo' && this.video.readyState < 2)
      )
        return;
      const p = point(e);
      if (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) return;
      canvas.setPointerCapture(e.pointerId);
      this.drag = { start: p, id: e.pointerId };
    };
    canvas.onpointermove = (e) => {
      if (this.drag?.id !== e.pointerId) return;
      const a = this.drag.start;
      const b = point(e);
      const x = Math.max(0, Math.min(1, b.x)),
        y = Math.max(0, Math.min(1, b.y));
      this.drag.rect = {
        x: Math.min(a.x, x),
        y: Math.min(a.y, y),
        w: Math.abs(x - a.x),
        h: Math.abs(y - a.y),
      };
      this.paint();
    };
    canvas.onpointerup = (e) => {
      if (this.drag?.id !== e.pointerId) return;
      const { start, rect } = this.drag;
      const s = this.scratch;
      this.drag = null;
      this.select(
        rect && rect.w * s.width >= 14 && rect.h * s.height >= 14 ? rect : this.at(start.x, start.y),
      );
    };
    canvas.onpointercancel = () => {
      this.drag = null;
      this.paint();
    };
    canvas.onkeydown = (e) => {
      if (e.key === 'Enter' && this.ready && this.canSelect) this.select(this.at(0.5, 0.5));
    };
  }

  paint() {
    const c = this.overlay,
      ctx = this.pen;
    const w = c.clientWidth,
      h = c.clientHeight,
      ratio = Math.min(window.devicePixelRatio || 1, 2);
    if (c.width !== Math.round(w * ratio) || c.height !== Math.round(h * ratio)) {
      c.width = Math.round(w * ratio);
      c.height = Math.round(h * ratio);
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    this.status.hidden = this.tag.hidden = this.priceTag.hidden = true;
    if (!this.ready) return;
    const b = this.bounds();
    const pos = (r) => ({ x: b.x + r.x * b.w, y: b.y + r.y * b.h, w: r.w * b.w, h: r.h * b.h });
    if (!this.box && !this.drag && this.canSelect) {
      for (const candidate of this.candidates) {
        const r = pos(candidate);
        ctx.lineWidth = 1.6;
        ctx.shadowColor = '#081817';
        ctx.shadowBlur = 5;
        ctx.strokeStyle = '#baffef';
        ctx.beginPath();
        ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w * 0.56, r.h * 0.56, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#96ffe3';
        ctx.beginPath();
        ctx.arc(r.x + r.w / 2, r.y + r.h / 2, 3.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;
      }
    }
    const size = Math.min(w * 0.52, h * 0.52, 260);
    const rect = this.drag?.rect || this.box;
    if (!rect && !this.canSelect) return;
    if (!rect && (this.candidates.length || this.source === 'photo')) return;
    const r = rect ? pos(rect) : { x: (w - size) / 2, y: (h - size) / 2, w: size, h: size };
    const col = rect ? '#7cffe1' : '#ffffffa8';
    ctx.lineWidth = rect ? 2.8 : 1.8;
    ctx.strokeStyle = col;
    ctx.lineCap = 'round';
    ctx.shadowColor = '#061716';
    ctx.shadowBlur = 5;
    const len = Math.min(23, r.w * 0.25, r.h * 0.25);
    for (const i of [0, 1])
      for (const j of [0, 1]) {
        const x = r.x + i * r.w,
          y = r.y + j * r.h;
        ctx.beginPath();
        ctx.moveTo(x + (i ? -len : len), y);
        ctx.lineTo(x, y);
        ctx.lineTo(x, y + (j ? -len : len));
        ctx.stroke();
      }
    if (this.busy && !this.reduced) {
      const y = r.y + (r.h * (1 + Math.sin(performance.now() / 280))) / 2;
      ctx.fillStyle = '#76f4d7';
      ctx.fillRect(r.x, y, r.w, 2);
    }
    ctx.shadowBlur = 0;
    if (this.box && !this.drag) {
      const isMoving = this.source !== 'photo' && !this.video.paused;
      if (r.x + r.w < 0 || r.y + r.h < 0 || r.x > w || r.y > h) return;
      this.status.textContent = this.t(isMoving ? 'locked' : 'still');
      this.status.hidden = false;
      this.tag.textContent = this.label || this.t('focus');
      this.tag.hidden = false;
      const x = Math.max(
        6,
        Math.min(w - this.tag.offsetWidth - 6, r.x + (r.w - this.tag.offsetWidth) / 2),
      );
      this.tag.style.left = x + 'px';
      const above = r.y > (this.hasResult ? 204 : 94);
      this.tag.style.top = Math.max(4, Math.min(h - 35, above ? r.y - 34 : r.y + r.h + 8)) + 'px';
      if (this.price && above && r.y + r.h < h - 85) {
        this.priceTag.textContent = this.price;
        this.priceTag.hidden = false;
        this.priceTag.style.top = r.y + r.h + 10 + 'px';
        const right = Math.min(w - this.priceTag.offsetWidth - 8, r.x + r.w - 10);
        this.priceTag.style.left = Math.max(6, right) + 'px';
      }
    }
  }

  capture() {
    // Copy the original source at full resolution. Never include UI or annotations.
    let sx = 0,
      sy = 0,
      sw = this.width,
      sh = this.height;
    if (this.box) {
      const b = this.box;
      const side = Math.max(b.w * sw, b.h * sh) * 1.35;
      const cx = (b.x + b.w / 2) * sw,
        cy = (b.y + b.h / 2) * sh;
      sx = Math.max(0, cx - side / 2);
      sy = Math.max(0, cy - side / 2);
      sw = Math.min(sw, cx + side / 2) - sx;
      sh = Math.min(sh, cy + side / 2) - sy;
    } else if (this.source === 'camera') {
      const r = this.bounds();
      const size = Math.min(this.overlay.clientWidth * 0.52, this.overlay.clientHeight * 0.52, 260);
      sw = sh = (size * 1.35 * this.width) / r.w;
      sx = (this.width - sw) / 2;
      sy = (this.height - sh) / 2;
    }
    const out = document.createElement('canvas');
    const factor = Math.min(1, 1280 / Math.max(sw, sh));
    out.width = Math.max(1, Math.round(sw * factor));
    out.height = Math.max(1, Math.round(sh * factor));
    out.getContext('2d').drawImage(this.media, sx, sy, sw, sh, 0, 0, out.width, out.height);
    return out;
  }
}
