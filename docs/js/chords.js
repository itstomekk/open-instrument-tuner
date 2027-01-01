// Several notes at once: chord names, a rough check of all strings, and fingerings.
// Pure functions, no browser APIs.

import FFT from "./vendor/fft.js";
import { midiToFreq } from "./music.js";

export const CHORD_TYPES = {
  "": { label: "major", steps: [0, 4, 7] },
  m: { label: "minor", steps: [0, 3, 7] },
  7: { label: "7", steps: [0, 4, 7, 10] },
  maj7: { label: "major 7", steps: [0, 4, 7, 11] },
  m7: { label: "minor 7", steps: [0, 3, 7, 10] },
  5: { label: "power chord", steps: [0, 7] },
  // For looking up only: the microphone does not try to tell these apart.
  // `must`: the notes a fingering may not leave out.
  sus2: { label: "sus2", steps: [0, 2, 7] },
  sus4: { label: "sus4", steps: [0, 5, 7] },
  add9: { label: "add9", steps: [0, 4, 7, 2] },
  6: { label: "6", steps: [0, 4, 7, 9] },
  m6: { label: "minor 6", steps: [0, 3, 7, 9] },
  9: { label: "9", steps: [0, 4, 7, 10, 2], must: [0, 1, 3, 4] },
  m7b5: { label: "minor 7♭5", steps: [0, 3, 6, 10], must: [0, 1, 2, 3] },
  dim: { label: "diminished", steps: [0, 3, 6] },
  dim7: { label: "diminished 7", steps: [0, 3, 6, 9], must: [0, 1, 2, 3] },
  aug: { label: "augmented", steps: [0, 4, 8] },
};
const TYPE_KEYS = ["", "m", "7", "maj7", "m7", "5"]; // object order would put numbers first
export const BROWSE_TYPES = ["", "m", "7", "maj7", "m7", "sus2", "sus4", "add9", "6", "m6", "9", "m7b5", "dim", "dim7", "aug", "5"];

const cents = (a, b) => 1200 * Math.log2(a / b);

export class Spectrum {
  constructor(sampleRate, size) {
    this.sampleRate = sampleRate;
    this.size = size * 2 ** Math.max(0, Math.round(Math.log2(sampleRate / 48000)));
    this.fft = new FFT(this.size);
    this.input = new Float64Array(this.size);
    this.output = this.fft.createComplexArray();
    this.bins = new Float64Array(this.size / 2);
    this.window = Float64Array.from({ length: this.size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / this.size));
  }
  /** `samples` must hold `this.size` values. */
  measure(samples) {
    for (let i = 0; i < this.size; i++) this.input[i] = samples[i] * this.window[i];
    this.fft.realTransform(this.output, this.input);
    for (let i = 0; i < this.bins.length; i++) this.bins[i] = Math.hypot(this.output[2 * i], this.output[2 * i + 1]);
    return this;
  }
  /** Peak between two frequencies as { f, a }, the position read between the bins. */
  strongest(from, to) {
    const width = this.sampleRate / this.size;
    let best = 0;
    for (let i = Math.max(2, Math.floor(from / width)); i <= Math.ceil(to / width) && i < this.bins.length - 1; i++) {
      if (this.bins[i] >= this.bins[i - 1] && this.bins[i] >= this.bins[i + 1] && (!best || this.bins[i] > this.bins[best])) best = i;
    }
    return best ? this.at(best) : null;
  }
  at(i) {
    const [a, b, c] = [this.bins[i - 1], this.bins[i], this.bins[i + 1]].map((v) => Math.log(v + 1e-12));
    return { f: ((i + (a - c) / (2 * (a - 2 * b + c) || 1)) * this.sampleRate) / this.size, a: this.bins[i] };
  }
  peaks(from, to, floor) {
    const width = this.sampleRate / this.size;
    const lo = Math.max(2, Math.floor(from / width));
    const hi = Math.min(this.bins.length - 2, Math.ceil(to / width));
    let top = 0;
    for (let i = lo; i <= hi; i++) top = Math.max(top, this.bins[i]);
    const out = [];
    for (let i = lo; i <= hi; i++) {
      if (this.bins[i] > this.bins[i - 1] && this.bins[i] >= this.bins[i + 1] && this.bins[i] > top * floor) out.push(this.at(i));
    }
    return { list: out, top };
  }
}

export function loudness(samples) {
  let sum = 0;
  for (const v of samples) sum += v * v;
  return Math.sqrt(sum / samples.length);
}

/** True when every strong line is an overtone of one note. */
function isOneNote({ list, top }) {
  const strong = list.filter((p) => p.a > top * 0.06);
  if (strong.length === 0) return true;
  const total = strong.reduce((s, p) => s + Math.sqrt(p.a), 0);
  return [1, 2, 3].some((d) => {
    const base = strong[0].f / d;
    // A deeper fundamental only counts when there is some trace of it.
    if (d > 1 && !list.some((p) => Math.abs(cents(p.f, base)) < 35)) return false;
    const fits = strong.reduce((s, p) => {
      const h = Math.max(1, Math.round(p.f / base));
      return s + (Math.abs(cents(p.f, h * base)) < 14 + h ? Math.sqrt(p.a) : 0);
    }, 0);
    return fits / total > 0.9;
  });
}

const TEMPLATES = [];
for (let root = 0; root < 12; root++) {
  for (const type of TYPE_KEYS) {
    const t = new Float64Array(12);
    // Each note also brings a little of its 3rd and 5th overtone: a fifth and a third above.
    for (const step of CHORD_TYPES[type].steps) for (const [h, w] of [[0, 1], [7, 0.25], [4, 0.12]]) t[(root + step + h) % 12] += w;
    TEMPLATES.push({ root, type, t, size: Math.hypot(...t) });
  }
}

/**
 * Compares a measured Spectrum with every chord.
 * @returns {{one: boolean, scores: Float64Array|null, offset: number}}
 *   offset: how far the whole instrument is from A4, in cents
 */
export function scoreChords(spectrum, a4 = 440) {
  const found = spectrum.peaks(60, 2100, 0.01);
  if (isOneNote(found)) return { one: true, scores: null, offset: 0 };
  // A line that sits on an overtone of a lower, stronger one says less about the chord.
  const notes = found.list.map((p) => {
    const over = found.list.some((q) => {
      const h = Math.round(p.f / q.f);
      return h > 1 && h < 8 && q.a > p.a && Math.abs(cents(p.f, h * q.f)) < 12;
    });
    return { k: 69 + 12 * Math.log2(p.f / a4), a: p.a, w: Math.sqrt(p.a) * (over ? 0.6 : 1) };
  });
  // An instrument tuned a little low is still in tune with itself: find its own grid.
  let x = 0, y = 0;
  for (const n of notes) {
    x += n.a * Math.cos(2 * Math.PI * n.k);
    y += n.a * Math.sin(2 * Math.PI * n.k);
  }
  const shift = Math.atan2(y, x) / (2 * Math.PI);
  const chroma = new Float64Array(12);
  let bass = null;
  for (const n of notes) {
    const q = Math.round(n.k - shift);
    if (Math.abs(n.k - shift - q) > 0.35) continue;
    chroma[((q % 12) + 12) % 12] += n.w;
    if (bass === null && n.a > found.top * 0.1) bass = ((q % 12) + 12) % 12;
  }
  const size = Math.hypot(...chroma);
  if (!size) return { one: true, scores: null, offset: 0 };
  const scores = Float64Array.from(TEMPLATES, ({ root, type, t, size: ts }) => {
    let dot = 0;
    for (let i = 0; i < 12; i++) dot += chroma[i] * t[i];
    const extra = type === "5" ? -0.03 : CHORD_TYPES[type].steps.length > 3 ? -0.02 : 0;
    return dot / (size * ts) + (bass === root ? 0.06 : 0) + extra;
  });
  return { one: false, scores, offset: shift * 100 };
}

const winner = (scores) => scores.reduce((b, v, i) => (v > scores[b] ? i : b), 0);

/**
 * Turns a stream of scores into chord names. The first second after a strum decides,
 * because the quiet notes that make a seventh fade first.
 */
export class ChordListener {
  constructor() {
    this.strum();
  }
  /** Call when the strings are struck again. */
  strum() {
    this.sum = null;
    this.count = 0;
    this.ones = 0;
    this.other = 0;
  }
  /** True when a chord explains the strum nearly as well as the best one does. */
  fits(root, type) {
    const i = TEMPLATES.findIndex((t) => t.root === root && t.type === type);
    return Boolean(this.sum) && i >= 0 && (this.sum[winner(this.sum)] - this.sum[i]) / this.count < 0.02;
  }
  /** @returns {{root, type, offset} | "one" | "unsure" | null} null: keep listening */
  push({ one, scores, offset }) {
    if (one) {
      this.ones++;
      return this.count < 3 && this.ones >= 4 ? "one" : null;
    }
    // A change of chord without a clear strike.
    if (this.count >= 6) {
      const root = TEMPLATES[winner(scores)].root;
      this.other = root === TEMPLATES[winner(this.sum)].root ? 0 : this.other + 1;
      if (this.other >= 4) this.strum();
      else return null;
    }
    this.sum ??= new Float64Array(scores.length);
    scores.forEach((v, i) => (this.sum[i] += v));
    this.count++;
    if (this.count < 3) return null;
    const best = winner(this.sum);
    const { root, type } = TEMPLATES[best];
    const score = this.sum[best] / this.count;
    let rival = -Infinity;
    this.sum.forEach((v, i) => TEMPLATES[i].root !== root && (rival = Math.max(rival, v)));
    if (score < 0.78 || score - rival / this.count < 0.012) return "unsure";
    return { root, type, offset };
  }
}

/**
 * All open strings from one strum. Rough: strings share overtones, so expect errors
 * of a few cents and use it to see which strings to tune one at a time.
 * @returns {{one: boolean, strings: ({cents: number} | null)[]}} null: not heard
 */
export function checkStrum(spectrum, notes, a4 = 440) {
  const found = spectrum.peaks(24, 2100, 0.004);
  const strings = notes.map((midi) => {
    const f = midiToFreq(midi, a4);
    const span = 2 ** (75 / 1200);
    const readings = [];
    for (const h of f < 60 ? [1, 2, 3] : [1, 2]) {
      const p = spectrum.strongest((f * h) / span, f * h * span);
      if (p && p.a > found.top * 0.012) readings.push({ c: cents(p.f / h, f), w: p.a / h ** 2 });
    }
    if (readings.length === 0) return null;
    const first = readings[0];
    const near = readings.filter((r) => Math.abs(r.c - first.c) < 6);
    return { cents: near.reduce((s, r) => s + r.c * r.w, 0) / near.reduce((s, r) => s + r.w, 0) };
  });
  return { one: isOneNote(found), strings };
}

// ---------- fingerings ----------

// The shapes players learn first, for E A D G B E.
const FIRST_SHAPES = {
  C: "x32010", D: "xx0232", E: "022100", F: "133211", G: "320003", A: "x02220", B: "x24442",
  Am: "x02210", Bm: "x24432", Cm: "x35543", Dm: "xx0231", Em: "022000", Fm: "133111", Gm: "355333", "F#m": "244222",
  A7: "x02020", B7: "x21202", C7: "x32310", D7: "xx0212", E7: "020100", G7: "320001",
  Am7: "x02010", Dm7: "xx0211", Em7: "022030", Cmaj7: "x32000", Dmaj7: "xx0222", Fmaj7: "xx3210", Gmaj7: "320002", Amaj7: "x02120",
  E5: "022xxx", A5: "x022xx", D5: "xx023x",
};
const ROOTS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];

/** Fingers needed: one finger may lie flat across the lowest fret. */
function fingersFor(frets) {
  const pressed = frets.filter((f) => f > 0);
  if (pressed.length === 0) return { fingers: 0, barre: null };
  const low = Math.min(...pressed);
  const first = frets.indexOf(low);
  const last = frets.lastIndexOf(low);
  const flat = last > first && frets.slice(first, last + 1).every((f) => f !== 0 && f !== null);
  const count = pressed.filter((f) => f === low).length;
  // With an open string ringing and enough fingers, nobody lays one flat: open D.
  const separate = frets.includes(0) && pressed.length <= 4;
  if (flat && !separate && count > 1 && (pressed.length > 4 || last === frets.length - 1)) {
    return { fingers: pressed.length - count + 1, barre: { fret: low, from: first, to: last } };
  }
  return { fingers: pressed.length, barre: null };
}

/** Every playable shape, easiest first. Each is { frets: (number|null)[], barre }. */
function allShapes(notes, root, type) {
  const pcs = CHORD_TYPES[type].steps.map((s) => (root + s) % 12);
  const needed = CHORD_TYPES[type].must ?? (pcs.length > 3 ? [0, 1, 3] : pcs.map((_, i) => i));
  const must = new Set(needed.map((i) => pcs[i]));
  const n = notes.length;
  const lowest = notes.indexOf(Math.min(...notes));
  const need = type === "5" ? 2 : Math.min(n, n >= 6 ? 4 : n);
  const seen = new Map();
  for (let at = 1; at <= 9; at++) {
    const choices = notes.map((midi) => {
      const list = [0, at, at + 1, at + 2, at + 3].filter((f) => pcs.includes((midi + f) % 12));
      return [...new Set(list), null];
    });
    const frets = [];
    const walk = (i) => {
      if (i === n) {
        const played = frets.map((f, s) => (f === null ? -1 : s)).filter((s) => s >= 0);
        if (played.length < need) return;
        if (played.at(-1) - played[0] + 1 !== played.length) return; // a gap needs muting by hand
        const heard = new Set(played.map((s) => (notes[s] + frets[s]) % 12));
        if ([...must].some((pc) => !heard.has(pc))) return;
        const { fingers, barre } = fingersFor(frets);
        if (fingers > 4) return;
        const key = frets.join();
        if (seen.has(key)) return;
        const pressed = frets.filter((f) => f > 0);
        const low = pressed.length ? Math.min(...pressed) : 0;
        const high = pressed.length ? Math.max(...pressed) : 0;
        const bass = played.reduce((b, s) => (notes[s] + frets[s] < notes[b] + frets[b] ? s : b), played[0]);
        let cost = fingers * 1.1 + high * 1.2 + (high - low) * 0.7 + (n - played.length) * 1.5 + (barre ? 1.5 : 0);
        if (lowest === 0 && (notes[bass] + frets[bass]) % 12 !== root) cost += 4;
        if (pcs.some((pc) => !heard.has(pc))) cost += 2;
        if (type !== "5" && played.at(-1) !== n - 1) cost += 4; // the top string needs muting too
        seen.set(key, { frets: [...frets], barre, cost });
        return;
      }
      for (const f of choices[i]) {
        frets.push(f);
        walk(i + 1);
        frets.pop();
      }
    };
    walk(0);
  }
  const list = [...seen.values()].sort((p, q) => p.cost - q.cost);
  const standard = n === 6 && [0, 5, 10, 15, 19, 24].every((step, i) => notes[i] - notes[0] === step) && notes[0] % 12 === 4;
  const shape = standard && FIRST_SHAPES[ROOTS[root] + type];
  if (shape) {
    const frets = [...shape].map((c) => (c === "x" ? null : Number(c)));
    const rest = list.filter((l) => l.frets.join() !== frets.join());
    return [{ frets, barre: fingersFor(frets).barre }, ...rest];
  }
  return list;
}

/** The easiest ways to play a chord. */
export const fingerings = (notes, root, type, limit = 5) => allShapes(notes, root, type).slice(0, limit);

const lowestFret = ({ frets }) => Math.min(...frets.filter((f) => f > 0), 99);

/**
 * Ways that really differ, all along the neck: the easiest first, the rest from the
 * nut upwards. Two shapes count as the same when one only leaves out a string.
 */
export function variations(notes, root, type, limit = 12) {
  const kept = [];
  const places = new Map();
  for (const shape of allShapes(notes, root, type)) {
    const place = lowestFret(shape);
    if ((places.get(place) ?? 0) >= 2) continue;
    if (kept.some((k) => k.frets.every((f, i) => f === null || shape.frets[i] === null || f === shape.frets[i]))) continue;
    places.set(place, (places.get(place) ?? 0) + 1);
    kept.push(shape);
    if (kept.length === limit) break;
  }
  const [first, ...rest] = kept;
  return first ? [first, ...rest.sort((p, q) => lowestFret(p) - lowestFret(q))] : [];
}
