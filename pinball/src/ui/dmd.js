// Dot-matrix display. Text is drawn into a tiny low-res canvas (one pixel per dot), scaled up
// with nearest-neighbour sampling, then a cached dot mask is laid over it: cheap enough for a
// Fire tablet, crisp on a retina phone.

const COLS = 160;
const ROWS = 36;
const FONT = "800 {s}px system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

export class DMD {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.lo = document.createElement('canvas');
    this.lo.width = COLS;
    this.lo.height = ROWS;
    this.lctx = this.lo.getContext('2d', { willReadFrequently: false });
    this.color = '#ff8a3d';
    this.queue = [];
    this.cur = null;
    this.t = 0;
    this.mask = null;
    this.dirty = true;
    this.last = '';
  }

  setColor(c) {
    this.color = c;
    this.mask = null;
    this.dirty = true;
  }

  resize() {
    const r = this.canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.max(COLS, Math.round(r.width * dpr));
    this.canvas.height = Math.max(ROWS, Math.round(r.height * dpr));
    this.mask = null;
    this.dirty = true;
  }

  push(m) {
    // big moments jump the queue; small chatter is dropped when things get busy
    if (m.style === 'jackpot' || m.style === 'big' || m.style === 'alert') {
      this.queue = this.queue.filter((q) => q.style !== 'normal' && q.style !== 'bonus');
      this.queue.push(m);
      if (this.cur && this.cur.style === 'normal') this.cur = null;
    } else if (this.queue.length < 2) this.queue.push(m);
  }

  clear() {
    this.queue.length = 0;
    this.cur = null;
  }

  buildMask() {
    const W = this.canvas.width, H = this.canvas.height;
    const m = document.createElement('canvas');
    m.width = W;
    m.height = H;
    const c = m.getContext('2d');
    c.fillStyle = '#05030a';
    c.fillRect(0, 0, W, H);
    const dx = W / COLS, dy = H / ROWS;
    const r = Math.min(dx, dy) * 0.4;
    c.globalCompositeOperation = 'destination-out';
    c.fillStyle = '#000';
    for (let y = 0; y < ROWS; y += 1) {
      for (let x = 0; x < COLS; x += 1) {
        c.beginPath();
        c.arc((x + 0.5) * dx, (y + 0.5) * dy, r, 0, Math.PI * 2);
        c.fill();
      }
    }
    this.mask = m;
  }

  text(str, x, y, size, align = 'center', alpha = 1) {
    const c = this.lctx;
    c.font = FONT.replace('{s}', size);
    c.textAlign = align;
    c.textBaseline = 'middle';
    c.globalAlpha = alpha;
    // inverse frames punch the glyphs out of a lit background
    c.globalCompositeOperation = this.inverse ? 'destination-out' : 'source-over';
    c.fillText(str, x, y);
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 1;
  }

  fit(str, maxW, size) {
    const c = this.lctx;
    let s = size;
    c.font = FONT.replace('{s}', s);
    while (s > 7 && c.measureText(str).width > maxW) {
      s -= 1;
      c.font = FONT.replace('{s}', s);
    }
    return s;
  }

  /** info: { score, ball, balls, sub, timer, players… } */
  update(dt, info) {
    this.t += dt;
    if (!this.cur && this.queue.length) {
      this.cur = { ...this.queue.shift(), t: 0 };
    }
    if (this.cur) {
      this.cur.t += dt;
      if (this.cur.t > this.cur.dur) this.cur = this.queue.length ? { ...this.queue.shift(), t: 0 } : null;
    }
    const c = this.lctx;
    c.clearRect(0, 0, COLS, ROWS);
    c.fillStyle = '#fff';
    this.inverse = false;
    let key;
    const m = this.cur;
    if (m) {
      const u = m.t;
      if (m.style === 'jackpot') {
        // strobing inverse frame
        const inv = Math.floor(u * 10) % 2 === 0 && u < 0.8;
        if (inv) { c.fillRect(0, 0, COLS, ROWS); this.inverse = true; }
        const s = this.fit(m.text, COLS - 6, m.sub ? 17 : 22);
        const zoom = Math.min(1, u * 6);
        c.save();
        c.translate(COLS / 2, m.sub ? 12 : ROWS / 2);
        c.scale(zoom, zoom);
        this.text(m.text, 0, 0, s);
        c.restore();
        if (m.sub) this.text(m.sub, COLS / 2, 28, this.fit(m.sub, COLS - 8, 11));
        key = `j${m.text}${m.sub}${inv}${zoom}`;
      } else if (m.style === 'alert') {
        const on = Math.floor(u * 6) % 2 === 0;
        if (on) { c.fillRect(0, 0, COLS, ROWS); this.inverse = true; }
        this.text(m.text, COLS / 2, m.sub ? 13 : ROWS / 2, this.fit(m.text, COLS - 6, 20));
        if (m.sub) this.text(m.sub, COLS / 2, 28, this.fit(m.sub, COLS - 8, 10));
        key = `a${m.text}${on}`;
      } else {
        const big = m.style === 'big';
        const slide = Math.min(1, u * 8);
        const y0 = (1 - slide) * -12;
        this.text(m.text, COLS / 2, (m.sub ? 12 : ROWS / 2) + y0, this.fit(m.text, COLS - 6, big ? 19 : 16));
        if (m.sub) this.text(m.sub, COLS / 2, 28, this.fit(m.sub, COLS - 8, 10), 'center', slide);
        key = `n${m.text}${m.sub}${slide}`;
      }
    } else {
      const sc = info.score.toLocaleString();
      this.text(sc, COLS / 2, 13, this.fit(sc, COLS - 8, 22));
      c.fillRect(4, 25, COLS - 8, 1);
      this.text(info.left || '', 4, 31, 8, 'left');
      this.text(info.right || '', COLS - 4, 31, 8, 'right');
      if (info.center) this.text(info.center, COLS / 2, 31, this.fit(info.center, 70, 8));
      key = `s${sc}${info.left}${info.right}${info.center}`;
    }
    if (key === this.last && !this.dirty) return;
    this.last = key;
    this.dirty = false;
    this.draw();
  }

  draw() {
    const ctx = this.ctx;
    const W = this.canvas.width, H = this.canvas.height;
    if (!this.mask) this.buildMask();
    ctx.save();
    ctx.fillStyle = '#05030a';
    ctx.fillRect(0, 0, W, H);
    // glow pass (soft) then the hard dots
    ctx.imageSmoothingEnabled = true;
    ctx.globalAlpha = 0.35;
    ctx.filter = 'blur(3px)';
    this.tint(ctx, W, H);
    ctx.filter = 'none';
    ctx.globalAlpha = 1;
    ctx.imageSmoothingEnabled = false;
    this.tint(ctx, W, H);
    ctx.drawImage(this.mask, 0, 0);
    ctx.restore();
  }

  tint(ctx, W, H) {
    // colourise the white glyph layer with the DMD colour
    if (!this.tinted) {
      this.tinted = document.createElement('canvas');
      this.tinted.width = COLS;
      this.tinted.height = ROWS;
    }
    const t = this.tinted.getContext('2d');
    t.globalCompositeOperation = 'copy';
    t.drawImage(this.lo, 0, 0);
    t.globalCompositeOperation = 'source-in';
    t.fillStyle = this.color;
    t.fillRect(0, 0, COLS, ROWS);
    ctx.drawImage(this.tinted, 0, 0, W, H);
  }
}
