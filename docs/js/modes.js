// The three other things the page can listen for. Each mode has the same shape:
//   enter()              start afresh
//   strike(now)          the strings were just struck
//   listen(now)          look at the newest sound; true when something changed
//   view()               what to show at the top: { note, octave, verdict, detail, state }
//   demo(k)              notes for the k-th pluck of the demo
// `app` gives them the engine, the settings and the current tuning.

import { ChordListener, Spectrum, CHORD_TYPES, scoreChords, checkStrum, variations } from "./chords.js";
import { InstrumentView, SIGN, drawChordBox } from "./instrument.js";
import { centsBetween } from "./dsp.js";
import { midiToFreq, freqToMidi, noteName } from "./music.js";
import { ChordBook } from "./book.js";

const $ = (id) => document.getElementById(id);
const signed = (c) => (Math.round(c) === 0 ? "0" : c > 0 ? `+${Math.round(c)}` : `−${Math.round(-c)}`);
export const plural = (n) => `${n} ${n === 1 ? "cent" : "cents"}`;

function setLabel(el, text) {
  if (el.textContent !== text) el.textContent = text;
}

/** One box per string, with a sign and a number under the name. */
function stringCells(box, app, results, onPick) {
  box.replaceChildren(
    ...app.notes().map((midi, i) => {
      const { name, octave } = app.shown(midi);
      const r = results[i];
      const cell = document.createElement("button");
      cell.type = "button";
      cell.className = "cell";
      cell.dataset.state = r?.state ?? "none";
      const add = (tag, text) => cell.append(Object.assign(document.createElement(tag), { textContent: text }));
      add("b", name + octave);
      add("strong", r ? SIGN[r.state] ?? "–" : "–");
      add("span", r?.text ?? "");
      cell.setAttribute("aria-label", `${name}${octave}: ${r ? r.spoken : "not measured"}`);
      cell.addEventListener("click", () => onPick(i));
      return cell;
    }),
  );
}

// ---------- chords ----------

const suffix = (type) => type.replace("b5", "♭5");
const isMinor = (type) => /^(m(?!aj)|dim)/.test(type);
/** The usual spelling of a root when no key is given: E♭ major, but C♯ minor. */
const flatRoots = (type) => (isMinor(type) ? [3, 10] : type === "5" ? [3, 8, 10] : [1, 3, 8, 10]);
const WITH_BOX = new Set(["cuatro", "guitar", "ukulele", "mandolin", "banjo", "bouzouki", "custom"]);

export class ChordMode {
  constructor(app) {
    this.app = app;
    this.listener = new ChordListener();
    this.keys = new InstrumentView($("diagram"));
    this.trail = [];
    this.chord = null;
    this.shape = 0;
    $("other-shape").addEventListener("click", () => {
      this.pick((this.shape + 1) % this.shapes.length, false);
    });
    this.picked = new Map(); // fingerings the player prefers, by tuning and chord
    this.found = new Map();
    this.practice = null;
    this.book = new ChordBook(app, this);
    $("hear-chord").addEventListener("click", () => this.play());
  }

  name({ root, type, accidental }) {
    const midi = 60 + root + (this.app.tuning().transpose ?? 0);
    accidental ??= flatRoots(type).includes(((midi % 12) + 12) % 12) ? "flat" : "sharp";
    return noteName(midi, { style: this.app.settings.style, accidental }).name;
  }
  label(chord) {
    return this.name(chord) + suffix(chord.type);
  }

  /** All the ways to play a chord: shapes on the strings, or positions on a keyboard. */
  shapesOf({ root, type }) {
    const strings = this.stringsInBox();
    const id = `${strings}|${root}|${type}`;
    if (!this.found.has(id)) {
      const steps = [...CHORD_TYPES[type].steps].sort((a, b) => a - b);
      this.found.set(id, strings
        ? variations(strings, root, type)
        : steps.map((_, turn) => ({ turn, keys: steps.map((_, i) => 48 + root + steps[(turn + i) % steps.length] + (turn + i >= steps.length ? 12 : 0)) })));
    }
    return this.found.get(id);
  }
  preferred({ root, type }) {
    return this.picked.get(`${this.stringsInBox()}|${root}|${type}`) ?? 0;
  }
  shapeOf(chord) {
    return this.shapesOf(chord)[this.preferred(chord)];
  }
  soundOf(chord, shape = this.shapeOf(chord)) {
    if (shape?.keys) return shape.keys;
    if (!shape) return CHORD_TYPES[chord.type].steps.map((s) => 48 + chord.root + s);
    return this.stringsInBox().map((m, i) => (shape.frets[i] === null ? null : m + shape.frets[i])).filter((m) => m !== null);
  }

  /** The player tapped one of the ways to play the current chord. */
  pick(index, sound = true) {
    this.shape = index;
    this.picked.set(`${this.stringsInBox()}|${this.chord.root}|${this.chord.type}`, index);
    this.draw();
    this.book.redraw();
    if (sound) this.play();
  }
  /** The player tapped a chord somewhere, or the progression reached it. */
  choose(chord, { quiet = false } = {}) {
    if (!quiet) this.book.stop();
    this.message = null;
    this.looked = true;
    this.set({ ...chord, offset: 0 }, false);
    this.drawTrail();
    this.app.show();
    if (!quiet) this.play();
  }
  play() {
    this.app.hear(this.sounding().map((m) => midiToFreq(m, this.app.settings.a4)));
  }

  enter() {
    this.spectrum = null;
    this.message = null;
    this.trail = [];
    this.listener.strum();
    this.readyAt = 0;
    this.nextAt = 0;
    this.looked = false;
    this.practice = null;
    this.set(this.chord ?? { root: 0, type: "" }, false);
    this.drawTrail();
    this.book.enter();
  }

  /** The strings the box shows. A banjo's short string only drones along. */
  stringsInBox() {
    const { chordStrings } = this.app.tuning();
    const notes = chordStrings ? chordStrings.map((i) => this.app.notes()[i]) : this.app.notes();
    if (!WITH_BOX.has(this.app.settings.instrument) || notes.length < 3) return null;
    return this.app.settings.instrument === "banjo" && notes.length === 5 ? notes.slice(1) : notes;
  }

  set(chord, heard = true) {
    this.chord = chord;
    this.heard = heard;
    this.shapes = this.shapesOf(chord);
    this.shape = this.preferred(chord);
    this.draw();
  }

  tones() {
    return CHORD_TYPES[this.chord.type].steps.map((s) => (this.chord.root + s) % 12);
  }

  sounding() {
    return this.soundOf(this.chord, this.shapes[this.shape]);
  }

  draw() {
    const shape = this.shapes[this.shape];
    $("other-shape").hidden = this.shapes.length < 2;
    setLabel($("other-shape"), this.stringsInBox() ? "Another fingering" : "Another position");
    if (this.book?.shownFor !== undefined) this.book.sync();
    const label = this.label(this.chord);
    if (!shape?.frets) {
      if (!this.keys.keys?.[0]?.isConnected) this.keys.build("chromatic", "", null);
      this.keys.press(this.tones());
      $("diagram").setAttribute("aria-label", `${label} on a keyboard`);
      return;
    }
    const strings = this.stringsInBox();
    const spoken = shape.frets.map((f, i) => `${this.app.shown(strings[i]).name} ${f === null ? "muted" : f === 0 ? "open" : `fret ${f}`}`).join(", ");
    drawChordBox($("diagram"), shape, strings.map((m) => this.app.shown(m).name), `${label}: ${spoken}`);
  }

  /** The chords played so far, or the progression while playing along. */
  drawTrail() {
    const list = this.practice?.chords ?? this.trail;
    $("chord-trail").replaceChildren(
      ...list.map((c, i) => {
        const item = document.createElement("li");
        const button = Object.assign(document.createElement("button"), { type: "button", textContent: this.label(c) });
        if (this.practice ? i === this.practice.at : c === this.chord) button.setAttribute("aria-current", "true");
        button.addEventListener("click", () => {
          this.set(c);
          this.drawTrail();
          this.app.show();
        });
        item.append(button);
        return item;
      }),
    );
    $("chord-trail").hidden = list.length === 0;
  }

  strike(now) {
    this.listener.strum();
    if (this.practice) this.practice.struck = true;
    // The analysis looks back a third of a second. Wait until all of it is this strum.
    this.readyAt = now + 390;
  }

  listen(now) {
    const { engine, settings } = this.app;
    if (now < this.readyAt || now < this.nextAt) return false;
    this.nextAt = now + 60;
    this.spectrum ??= new Spectrum(engine.sampleRate, 16384);
    this.buffer ??= new Float32Array(this.spectrum.size);
    if (this.app.level() < 0.003 || !engine.latest(this.buffer)) return false;
    const answer = this.listener.push(scoreChords(this.spectrum.measure(this.buffer), settings.a4));
    if (answer === null) return false;
    if (this.practice) return this.judge(answer, now);
    if (typeof answer === "string") {
      this.message = answer;
      return true;
    }
    this.message = null;
    const last = this.trail.at(-1);
    this.set(answer);
    if (!last || last.root !== answer.root || last.type !== answer.type) {
      this.trail = [...this.trail, answer].slice(-8);
    } else {
      this.trail[this.trail.length - 1] = answer;
    }
    this.drawTrail();
    return true;
  }

  // ---------- playing along ----------

  startPractice(chords, mark) {
    this.practice = { chords, mark, at: 0, struck: false, last: null, note: "", began: null, best: null };
    this.listener.strum();
    this.expect();
  }
  expect() {
    const p = this.practice;
    p.mark(p.at);
    this.set({ ...p.chords[p.at], offset: 0 }, false);
    this.drawTrail();
    this.app.show();
  }
  /** Was that the chord we are waiting for? */
  judge(answer, now) {
    const p = this.practice;
    const want = p.chords[p.at];
    if (typeof answer === "string") {
      if (!p.struck) return false;
      p.note = answer === "one" ? "Strum at least three strings together." : "Not clear. Let every string ring.";
      return true;
    }
    const right = (answer.root === want.root && (answer.type === "5" || isMinor(answer.type) === isMinor(want.type))) || this.listener.fits(want.root, want.type);
    // The tail of the strum just accepted says nothing about the next chord.
    if (!p.struck && (!right || answer.root === p.last)) return false;
    if (!right) {
      p.note = `That sounded like ${this.label(answer)}.`;
      return true;
    }
    p.struck = false;
    p.last = want.root;
    p.note = "";
    p.began ??= now;
    p.at++;
    if (p.at === p.chords.length) {
      const seconds = (now - p.began) / 1000;
      const record = p.best === null || seconds < p.best;
      p.note = `Round done in ${seconds.toFixed(1)} s.${p.best !== null && record ? " Your best so far." : ""}`;
      p.best = record ? seconds : p.best;
      p.at = 0;
      p.began = null;
    }
    this.expect();
    return true;
  }

  view() {
    const running = Boolean(this.app.engine.source);
    if (this.practice && !running) this.book.stop();
    if (this.practice) {
      const p = this.practice;
      const next = p.chords[(p.at + 1) % p.chords.length];
      return { note: this.label(this.chord), verdict: `Play ${this.label(this.chord)}`, detail: `${p.note ? `${p.note} ` : ""}Chord ${p.at + 1} of ${p.chords.length}, then ${this.label(next)}.`, state: "idle", bright: true };
    }
    if (this.message) {
      return this.message === "one"
        ? { verdict: "One note", detail: "Strum at least three strings together.", state: "idle" }
        : { verdict: "Not sure", detail: "Let every string ring and strum once more.", state: "idle" };
    }
    if (running && !this.heard && this.trail.length === 0 && !this.looked) return { verdict: "Strum a chord", detail: "Let it ring for a second.", state: "idle" };
    const c = this.chord;
    const tones = this.tones().map((pc) => this.name({ root: pc, type: c.type, accidental: c.accidental })).join(" ");
    const off = this.heard && Math.abs(c.offset ?? 0) > 12 ? ` Your instrument is about ${plural(Math.round(Math.abs(c.offset)))} ${c.offset < 0 ? "low" : "high"}.` : "";
    return { note: this.label(c), verdict: `${this.name(c)} ${CHORD_TYPES[c.type].label}`, detail: `Notes: ${tones}.${off}`, state: "idle", bright: true };
  }

  demo(k) {
    const [root, type] = [[0, ""], [7, ""], [9, "m"], [5, ""]][k % 4];
    const chord = this.practice ? this.chord : { root, type };
    return this.soundOf(chord).map((m) => ({ freq: midiToFreq(m, this.app.settings.a4) }));
  }
}

// ---------- all strings at once ----------

const ROUGH = 8; // cents; one strum cannot be read more finely on every string

export class StrumMode {
  constructor(app) {
    this.app = app;
  }
  enter() {
    this.spectrum = null;
    this.results = [];
    this.measureAt = null;
    this.message = null;
    this.draw();
  }
  strike(now) {
    this.measureAt = now + 850;
  }
  listen(now) {
    if (this.measureAt === null || now < this.measureAt) return false;
    this.measureAt = null;
    const { engine, settings } = this.app;
    this.spectrum ??= new Spectrum(engine.sampleRate, 32768);
    this.buffer ??= new Float32Array(this.spectrum.size);
    if (!engine.latest(this.buffer)) return false;
    const { one, strings } = checkStrum(this.spectrum.measure(this.buffer), this.app.notes(), settings.a4);
    this.message = one ? "one" : null;
    if (!one) {
      this.results = strings.map((s) => {
        if (!s) return { state: "none", text: "not heard", spoken: "not heard" };
        const c = Math.round(s.cents);
        const state = Math.abs(s.cents) <= ROUGH ? "good" : c < 0 ? "flat" : "sharp";
        return { state, text: signed(s.cents), spoken: state === "good" ? "fine" : `about ${plural(Math.abs(c))} too ${c < 0 ? "low" : "high"}` };
      });
    }
    this.draw();
    return true;
  }
  draw() {
    stringCells($("strum-cells"), this.app, this.results, (i) => this.app.tuneString(i));
  }
  signs() {
    return this.app.notes().map((_, i) => (this.results[i] ? SIGN[this.results[i].state] ?? "" : null));
  }
  view() {
    if (this.message) return { verdict: "One string", detail: "Strum all the open strings together.", state: "idle" };
    if (this.results.length === 0) {
      return { verdict: this.app.engine.source ? "Strum all strings" : "Ready to listen", detail: "Play every open string in one stroke and let them ring.", state: "idle" };
    }
    const off = this.results.filter((r) => r.state !== "good").length;
    if (off === 0) return { verdict: "All strings fit", detail: "A quick check. For exact tuning play them one at a time.", state: "good" };
    return { verdict: `Check ${off} ${off === 1 ? "string" : "strings"}`, detail: "This is a rough check. Tap a marked string to tune it alone.", state: "idle" };
  }
  demo() {
    const off = [0, -16, 2, 13, 0, -3];
    return this.app.notes().map((m, i) => ({ freq: midiToFreq(m, this.app.settings.a4), cents: off[i % 6] }));
  }
}

// ---------- 12th fret ----------

const GOOD_FRET = 3;

export class FretMode {
  constructor(app) {
    this.app = app;
    $("fret-again").addEventListener("click", () => {
      this.enter();
      app.show();
    });
  }
  enter() {
    this.results = [];
    this.begin();
    this.draw();
  }
  begin() {
    this.step = "open"; // then "fret", then "done"
    this.index = null;
    this.open = null;
    this.collected = [];
    this.quietUntil = 0;
  }
  strike(now) {
    this.collected = [];
    this.quietUntil = now + 220; // a string starts sharp and settles
    if (this.step === "done") this.fresh = true;
  }
  /** Takes the single-note readings the tuner makes. */
  hear(freq, now) {
    if (now < this.quietUntil) return false;
    const { settings } = this.app;
    const notes = this.app.notes();
    if (this.step === "done") {
      if (!this.fresh || this.nearest(freq, notes) === null) return false;
      this.begin();
    }
    if (this.step === "open") {
      const i = this.nearest(freq, notes);
      if (i === null) return false;
      if (i !== this.index) this.collected = [];
      this.index = i;
      const value = this.collect(centsBetween(freq, midiToFreq(notes[i], settings.a4)));
      if (value === null) return false;
      this.open = value;
      this.step = "fret";
      this.collected = [];
      return true;
    }
    const target = midiToFreq(notes[this.index], settings.a4) * 2 * 2 ** (this.open / 1200);
    const off = centsBetween(freq, target);
    if (Math.abs(off) > 90) return false;
    const value = this.collect(off);
    if (value === null) return false;
    this.off = value;
    const state = Math.abs(value) <= GOOD_FRET ? "good" : value < 0 ? "flat" : "sharp";
    this.results[this.index] = { state, text: signed(value), spoken: state === "good" ? "fine" : `12th fret ${plural(Math.round(Math.abs(value)))} too ${value < 0 ? "low" : "high"}` };
    this.step = "done";
    this.fresh = false;
    this.draw();
    return true;
  }
  nearest(freq, notes) {
    const k = freqToMidi(freq, this.app.settings.a4);
    const only = this.app.locked();
    const i = only ?? notes.reduce((b, m, j) => (Math.abs(k - m) < Math.abs(k - notes[b]) ? j : b), 0);
    return Math.abs(k - notes[i]) < 0.9 ? i : null;
  }
  collect(value) {
    this.collected.push(value);
    if (this.collected.length < 24) return null;
    return [...this.collected].sort((a, b) => a - b)[12];
  }
  draw() {
    stringCells($("fret-cells"), this.app, this.results, (i) => {
      this.app.lock(i);
      this.begin();
      this.app.show();
    });
  }
  view() {
    const name = this.index === null ? "" : this.app.shown(this.app.notes()[this.index]).name;
    if (!this.app.engine.source) return { verdict: "Ready to listen", detail: "Checks whether your instrument stays in tune higher up the neck.", state: "idle" };
    if (this.step === "open") {
      const only = this.app.locked();
      const which = only === null ? "an open string" : `the open ${this.app.shown(this.app.notes()[only]).name} string`;
      return { verdict: "1. Open string", detail: `Play ${which} and let it ring.`, state: "idle", index: only };
    }
    if (this.step === "fret") return { verdict: "2. Fret 12", detail: `Now press the ${name} string at fret 12, lightly, and play it.`, state: "idle", index: this.index };
    const state = this.results[this.index].state;
    const size = plural(Math.round(Math.abs(this.off)));
    const shared = { index: this.index, state };
    if (state === "good") return { ...shared, verdict: "Fret 12 fits", detail: `The ${name} string stays in tune up the neck. Play the next open string.` };
    const move = this.app.settings.instrument === "guitar" || this.app.settings.instrument === "bass" || this.app.settings.instrument === "custom" ? "If your bridge has a movable saddle, move it" : "If your bridge moves, move it";
    return state === "sharp"
      ? { ...shared, verdict: `${size} sharp`, detail: `${move} away from the neck. Pressing hard also raises the note.` }
      : { ...shared, verdict: `${size} flat`, detail: `${move} toward the neck, then tune the open string again.` };
  }
  demo(k) {
    const notes = this.app.notes();
    const i = this.app.locked() ?? Math.floor(k / 2) % notes.length;
    const at = this.step === "fret" ? this.index : i;
    return [{ freq: midiToFreq(notes[at], this.app.settings.a4) * (this.step === "fret" ? 2 : 1), cents: this.step === "fret" ? [7, 1, -6][at % 3] : 0 }];
  }
}
