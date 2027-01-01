// The three pictures: the string, the last ten seconds, the spectrum.

const still = matchMedia("(prefers-reduced-motion: reduce)");

/** Sizes a canvas to its box and returns a context in CSS pixels. */
function prepare(canvas) {
  const ratio = Math.min(devicePixelRatio || 1, 2);
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
  }
  const g = canvas.getContext("2d");
  g.setTransform(ratio, 0, 0, ratio, 0, 0);
  g.clearRect(0, 0, w, h);
  return { g, w, h };
}

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/**
 * The microphone signal, cut into lengths of exactly two target periods and drawn
 * on top of itself. If the string is at the target pitch every cut looks the same
 * and the picture stands still. Sharp drifts right, flat drifts left.
 */
export class StringView {
  constructor(canvas) {
    this.canvas = canvas;
    this.traces = [];
    this.gain = 0;
    this.peak = 0.01;
    this.ghost = null; // the pluck before this one: { shape, drift, since }
    this.kept = null;
  }

  /** Remembers the pluck that just ended. `drift` is in periods per second. */
  remember(drift) {
    this.ghost = this.kept && { shape: this.kept, drift, since: performance.now() };
  }

  draw(engine, target, sounding) {
    const { g, w, h } = prepare(this.canvas);
    const mid = h / 2;
    const points = Math.max(160, Math.min(560, Math.round(w / 2.5)));
    const keep = still.matches ? 1 : 16;

    if (target && engine.ctx && engine.written > 16384) {
      const period = engine.sampleRate / target;
      const span = period * 2;
      const start = Math.floor((engine.written - span - 4) / period) * period;
      const trace = new Float32Array(points + 1);
      let peak = 0;
      for (let i = 0; i <= points; i++) {
        // Read backwards so that a sharp string drifts right, like the needle.
        const v = engine.sampleAt(start + span * (1 - i / points));
        trace[i] = v;
        peak = Math.max(peak, Math.abs(v));
      }
      this.peak = Math.max(peak, this.peak * 0.985, 0.002);
      this.traces.push(trace);
      if (sounding) this.kept = trace;
    } else {
      this.traces.shift();
    }
    while (this.traces.length > keep) this.traces.shift();
    this.gain += ((sounding ? 1 : 0) - this.gain) * 0.09;

    const amp = (mid - 8) * this.gain;
    g.strokeStyle = "#fff";
    g.lineJoin = "round";
    if (this.traces.length === 0 || this.gain < 0.01) {
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(0, mid);
      g.lineTo(w, mid);
      g.stroke();
      return;
    }
    if (this.ghost && !this.hideGhost) this.drawGhost(g, w, mid, amp);
    this.traces.forEach((trace, n) => {
      const age = (n + 1) / this.traces.length;
      g.globalAlpha = age === 1 ? 1 : 0.05 + 0.22 * age * age;
      g.lineWidth = age === 1 ? 2.25 : 1.5;
      g.beginPath();
      const last = trace.length - 1;
      for (let i = 0; i <= last; i++) {
        const x = i / last;
        // Held at both ends, as a string is.
        const pinned = Math.min(1, Math.min(x, 1 - x) / 0.12);
        const y = mid - (trace[i] / this.peak) * amp * Math.sin((pinned * Math.PI) / 2);
        i ? g.lineTo(x * w, y) : g.moveTo(0, y);
      }
      g.stroke();
    });
    g.globalAlpha = 1;
  }

  /** The earlier pluck, still moving at its own speed, for comparison. */
  drawGhost(g, w, mid, amp) {
    const { shape, drift, since } = this.ghost;
    const last = shape.length - 1;
    const period = last / 2;
    const shift = still.matches ? 0 : ((performance.now() - since) / 1000) * drift * period;
    const peak = shape.reduce((m, v) => Math.max(m, Math.abs(v)), 0.001);
    g.save();
    g.globalAlpha = 0.6;
    g.lineWidth = 2;
    g.setLineDash([3, 7]);
    g.beginPath();
    for (let i = 0; i <= last; i++) {
      const x = i / last;
      const pinned = Math.sin((Math.min(1, Math.min(x, 1 - x) / 0.12) * Math.PI) / 2);
      const at = (((i - shift) % period) + period) % period;
      const y = mid - (shape[Math.floor(at)] / peak) * amp * 0.8 * pinned;
      i ? g.lineTo(x * w, y) : g.moveTo(0, y);
    }
    g.stroke();
    g.restore();
  }
}

/** Where the pitch lies among all twelve notes. The tape slides, the pointer stays. */
export class TapeView {
  constructor(canvas) {
    this.canvas = canvas;
    this.at = null;
  }
  /** `midi` is fractional, `target` whole, `name` turns a whole number into text. */
  draw(midi, target, name) {
    const { g, w, h } = prepare(this.canvas);
    if (midi === null) {
      this.at = null;
      return;
    }
    this.at = this.at === null || still.matches || Math.abs(midi - this.at) > 5 ? midi : this.at + (midi - this.at) * 0.25;
    const step = Math.max(64, Math.min(130, w / 6));
    const nearest = Math.round(midi);
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillStyle = g.strokeStyle = "#fff";
    for (let n = Math.floor(this.at - w / step / 2); n <= this.at + w / step / 2 + 1; n++) {
      const x = w / 2 + (n - this.at) * step;
      g.globalAlpha = n === nearest ? 1 : 0.72;
      g.font = `${n === nearest ? 700 : 500} ${n === nearest ? 19 : 15}px 'Instrument Sans', sans-serif`;
      const text = name(n);
      g.fillText(text, x, h / 2 + 4);
      if (n === target) {
        g.globalAlpha = 1;
        g.lineWidth = 2;
        const half = g.measureText(text).width / 2 + 9;
        g.beginPath();
        g.roundRect(x - half, 9, half * 2, h - 11, 6);
        g.stroke();
      }
    }
    g.globalAlpha = 1;
    g.beginPath();
    g.moveTo(w / 2 - 6, 0);
    g.lineTo(w / 2 + 6, 0);
    g.lineTo(w / 2, 7);
    g.fill();
  }
}

/** Cents over the last ten seconds. */
export class HistoryView {
  constructor(canvas) {
    this.canvas = canvas;
    this.points = [];
  }
  push(t, cents, state) {
    this.points.push({ t, cents, state });
    while (this.points.length && this.points[0].t < t - 11000) this.points.shift();
  }
  clear() {
    this.points = [];
  }
  draw(now, tolerance) {
    const { g, w, h } = prepare(this.canvas);
    const left = 34;
    const y = (c) => h / 2 - (Math.max(-55, Math.min(55, c)) / 55) * (h / 2 - 8);
    const x = (t) => w - ((now - t) / 10000) * (w - left);
    g.fillStyle = css("--good-wash");
    g.fillRect(left, y(tolerance), w - left, y(-tolerance) - y(tolerance));
    g.font = "500 12px 'Instrument Sans', sans-serif";
    g.textBaseline = "middle";
    g.lineWidth = 1;
    for (const c of [50, 25, 0, -25, -50]) {
      g.fillStyle = css("--muted");
      g.fillText(c > 0 ? `+${c}` : c < 0 ? `−${-c}` : "0", 0, y(c));
      g.strokeStyle = css("--line");
      g.beginPath();
      g.moveTo(left, y(c));
      g.lineTo(w, y(c));
      g.stroke();
    }
    g.save();
    g.beginPath();
    g.rect(left, 0, w - left, h);
    g.clip();
    g.lineWidth = 2.5;
    g.lineCap = "round";
    const colour = { flat: css("--flat-line"), sharp: css("--sharp-line"), good: css("--good-line") };
    for (let i = 1; i < this.points.length; i++) {
      const a = this.points[i - 1];
      const b = this.points[i];
      if (b.t - a.t > 250 || Math.abs(b.cents - a.cents) > 60) continue;
      g.strokeStyle = colour[b.state];
      g.beginPath();
      g.moveTo(x(a.t), y(a.cents));
      g.lineTo(x(b.t), y(b.cents));
      g.stroke();
    }
    g.restore();
  }
}

/** Live spectrum on a musical (logarithmic) scale, with the note's overtones marked. */
export class SpectrumView {
  constructor(canvas) {
    this.canvas = canvas;
    this.bins = null;
  }
  draw(engine, freq) {
    const { g, w, h } = prepare(this.canvas);
    const lo = 30;
    const hi = 6000;
    const floor = h - 20;
    const x = (f) => (Math.log(f / lo) / Math.log(hi / lo)) * w;
    g.font = "500 12px 'Instrument Sans', sans-serif";
    g.textBaseline = "alphabetic";
    g.lineWidth = 1;
    for (const f of [50, 100, 200, 500, 1000, 2000, 5000]) {
      g.strokeStyle = css("--line");
      g.beginPath();
      g.moveTo(x(f), 0);
      g.lineTo(x(f), floor);
      g.stroke();
      g.fillStyle = css("--muted");
      g.textAlign = "center";
      g.fillText(f >= 1000 ? `${f / 1000}k` : f, x(f), h - 4);
    }
    g.textAlign = "left";
    if (!engine.source) return;
    const an = engine.analyser;
    this.bins ??= new Float32Array(an.frequencyBinCount);
    an.getFloatFrequencyData(this.bins);
    const width = engine.sampleRate / an.fftSize;
    const y = (db) => floor - Math.max(0, Math.min(1, (db + 105) / 80)) * (floor - 6);
    g.fillStyle = css("--ink");
    g.beginPath();
    g.moveTo(0, floor);
    for (let px = 0; px <= w; px += 1.5) {
      const from = (lo * (hi / lo) ** (px / w)) / width;
      const to = (lo * (hi / lo) ** ((px + 1.5) / w)) / width;
      let db = -200;
      if (to - from < 1) {
        const i = Math.floor(from);
        db = this.bins[i] + (this.bins[i + 1] - this.bins[i]) * (from - i);
      } else {
        for (let i = Math.floor(from); i <= to; i++) db = Math.max(db, this.bins[i]);
      }
      g.lineTo(px, y(Number.isFinite(db) ? db : -200));
    }
    g.lineTo(w, floor);
    g.fill();
    if (!freq) return;
    g.strokeStyle = g.fillStyle = css("--state");
    g.lineWidth = 2;
    for (let n = 1; n <= 8 && freq * n < hi; n++) {
      const px = x(freq * n);
      g.globalAlpha = n === 1 ? 1 : 0.45;
      g.beginPath();
      g.moveTo(px, 0);
      g.lineTo(px, floor);
      g.stroke();
    }
    g.globalAlpha = 1;
    const label = `${freq.toFixed(1)} Hz`;
    const at = Math.min(x(freq) + 6, w - 70);
    g.fillStyle = css("--paper");
    g.fillRect(at - 3, 0, g.measureText(label).width + 6, 18);
    g.fillStyle = css("--state");
    g.fillText(label, at, 13);
  }
}
