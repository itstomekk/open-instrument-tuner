// The chord browser under the stage: popular chords, every way to play one, and
// progressions that can be listened to or played along with.

import { BROWSE_TYPES, CHORD_TYPES } from "./chords.js";
import { drawChordBox } from "./instrument.js";
import { midiToFreq } from "./music.js";

const $ = (id) => document.getElementById(id);

const POPULAR = [[0, ""], [7, ""], [2, ""], [9, ""], [4, ""], [5, ""], [9, "m"], [4, "m"], [2, "m"], [11, "m"], [4, "7"], [9, "7"]];

// Each step is a Roman numeral: lower case is minor, a flat sign lowers the root.
export const PROGRESSIONS = [
  { id: "pop", label: "Pop, four chords", steps: "I V vi IV", about: "The most used loop in pop." },
  { id: "fifties", label: "50s doo-wop", steps: "I vi IV V", about: "Ballads and doo-wop." },
  { id: "sad", label: "Pop, starting sad", steps: "vi IV I V", about: "The pop loop, started on its minor chord." },
  { id: "three", label: "Three chords", steps: "I IV V I", about: "Folk, country, punk and rock." },
  { id: "rock", label: "Classic rock", steps: "I ♭VII IV I", about: "Borrows one chord from outside the key." },
  { id: "blues", label: "12-bar blues", steps: "I7 I7 I7 I7 IV7 IV7 I7 I7 V7 IV7 I7 V7", about: "Twelve bars, three chords, all sevenths." },
  { id: "jazz", label: "Jazz ii V I", steps: "ii7 V7 Imaj7 Imaj7", about: "The basic move of jazz." },
  { id: "turnaround", label: "Jazz turnaround", steps: "Imaj7 vi7 ii7 V7", about: "Leads the end of a tune back to its start." },
  { id: "canon", label: "Pachelbel's Canon", steps: "I V vi iii IV I IV V", about: "Eight chords over a falling bass." },
  { id: "minor", label: "Minor pop", steps: "i ♭VI ♭III ♭VII", about: "Dark and wide, common in film music.", minor: true },
  { id: "andalusian", label: "Flamenco", steps: "i ♭VII ♭VI V", about: "The Andalusian cadence, four steps down.", minor: true },
  { id: "folia", label: "La Folia", steps: "i V i ♭VII ♭III ♭VII i V", about: "One of the oldest progressions in Europe.", minor: true },
];
const DEGREES = { I: 0, II: 2, III: 4, IV: 5, V: 7, VI: 9, VII: 11 };
const FLAT_KEYS = { major: [1, 3, 5, 8, 10], minor: [0, 2, 3, 5, 7, 10] };

/** The chords of a progression in a key: [{ root, type, step, accidental }]. */
export function chordsIn(progression, key) {
  return progression.steps.split(" ").map((step) => {
    const [, flat, degree, rest] = /^(♭?)([IV]+|[iv]+)(.*)$/.exec(step);
    const root = (key + DEGREES[degree.toUpperCase()] - (flat ? 1 : 0) + 12) % 12;
    const minor = degree === degree.toLowerCase();
    const type = minor ? `m${rest}` : rest;
    const scale = progression.minor ? "minor" : "major";
    const accidental = FLAT_KEYS[scale].includes(key) || (flat && !progression.minor) ? "flat" : "sharp";
    return { root, type, step, accidental };
  });
}

export class ChordBook {
  /** `player` is the chord mode: it knows the names, the shapes and the current chord. */
  constructor(app, player) {
    this.app = app;
    this.player = player;
    this.key = 7;
    this.progression = PROGRESSIONS[0];
    this.run = 0;
    for (const p of PROGRESSIONS) $("prog").append(new Option(p.label, p.id));
    $("prog").addEventListener("change", (e) => {
      const before = this.progression;
      this.progression = PROGRESSIONS.find((p) => p.id === e.target.value);
      // Between major and minor, go to the relative key: it has the same easy chords.
      if (Boolean(before.minor) !== Boolean(this.progression.minor)) this.key = (this.key + (before.minor ? 3 : 9)) % 12;
      this.stop();
      this.fillKeys();
      this.drawProgression();
    });
    $("prog-key").addEventListener("change", (e) => {
      this.key = Number(e.target.value);
      this.stop();
      this.drawProgression();
    });
    $("prog-play").addEventListener("click", () => (this.playing ? this.stop() : this.play()));
    $("prog-along").addEventListener("click", () => this.playAlong());
  }

  /** A new tuning, instrument or note naming: everything is drawn again. */
  enter() {
    this.stop();
    this.shownFor = null;
    $("popular").replaceChildren(...POPULAR.map(([root, type]) => this.card({ root, type }, () => this.player.choose({ root, type }))));
    this.fillKeys();
    this.drawProgression();
    this.sync();
  }

  chip(text, on, action) {
    const b = Object.assign(document.createElement("button"), { type: "button", textContent: text });
    b.setAttribute("aria-pressed", String(on));
    b.addEventListener("click", action);
    return b;
  }

  /** A button with a name, a small chord box and a line under it. */
  card(chord, action, { shape = this.player.shapeOf(chord), title = this.player.label(chord), below = "" } = {}) {
    const b = Object.assign(document.createElement("button"), { type: "button", className: "shape" });
    b.append(Object.assign(document.createElement("b"), { textContent: title }));
    const strings = this.player.stringsInBox();
    if (shape?.frets) {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("class", "diagram");
      drawChordBox(svg, shape, strings.map((m) => this.app.shown(m).name), "");
      svg.setAttribute("aria-hidden", "true");
      b.append(svg);
    } else if (shape) {
      b.append(Object.assign(document.createElement("em"), { textContent: shape.keys.map((m) => this.player.name({ ...chord, root: m % 12 })).join(" ") }));
    }
    if (below) b.append(Object.assign(document.createElement("span"), { textContent: below }));
    b.addEventListener("click", action);
    return b;
  }

  /** Follows the chord shown on the stage. */
  sync() {
    const { player } = this;
    const c = player.chord;
    const id = `${c.root}|${c.type}`;
    if (this.shownFor !== id) {
      this.shownFor = id;
      const label = player.label(c);
      const n = player.shapes.length;
      const what = player.stringsInBox() ? "way" : "position";
      $("ways-title").textContent = `${label}: ${n} ${what}${n === 1 ? "" : "s"} to play it`;
      $("roots").replaceChildren(...Array.from({ length: 12 }, (_, root) => this.chip(player.name({ root, type: c.type }), root === c.root, () => player.choose({ root, type: c.type }))));
      $("types").replaceChildren(...BROWSE_TYPES.map((type) => this.chip(CHORD_TYPES[type].label, type === c.type, () => player.choose({ root: c.root, type }))));
      $("ways").replaceChildren(...player.shapes.map((shape, i) => this.card(c, () => player.pick(i), { shape, title: placeOf(shape) })));
    }
    [...$("ways").children].forEach((b, i) => b.setAttribute("aria-pressed", String(i === player.shape)));
  }

  fillKeys() {
    const { minor } = this.progression;
    $("prog-key").replaceChildren(...Array.from({ length: 12 }, (_, key) => {
      const accidental = FLAT_KEYS[minor ? "minor" : "major"].includes(key) ? "flat" : "sharp";
      return new Option(`${this.player.name({ root: key, type: "", accidental })} ${minor ? "minor" : "major"}`, key);
    }));
    $("prog-key").value = this.key;
  }

  drawProgression() {
    this.chords = chordsIn(this.progression, this.key);
    $("prog-about").textContent = this.progression.about;
    $("prog-chords").replaceChildren(...this.chords.map((c) => {
      const li = document.createElement("li");
      li.append(this.card(c, () => this.player.choose(c), { below: c.step }));
      return li;
    }));
  }

  /** A fingering picked in the browser is used in the progression too. */
  redraw() {
    if (!this.playing) this.drawProgression();
  }

  mark(index) {
    [...$("prog-chords").children].forEach((li, i) => li.firstChild.toggleAttribute("aria-current", i === index));
  }

  async play() {
    const { engine, settings } = this.app;
    const run = ++this.run;
    this.player.practice = null;
    this.playing = true;
    $("prog-play").textContent = "Stop";
    const bar = Number($("prog-tempo").value);
    await engine.open();
    const sounds = [];
    for (const c of this.chords) {
      sounds.push(engine.render(this.player.soundOf(c).map((m) => midiToFreq(m, settings.a4)), 3.4));
      await new Promise((done) => setTimeout(done)); // let the page breathe
      if (run !== this.run) return;
    }
    let next = engine.ctx.currentTime + 0.15;
    let k = 0;
    const plan = () => {
      const now = engine.ctx.currentTime;
      engine.quietUntil = performance.now() + bar * 1000 + 600;
      while (next < now + 0.4) {
        const i = k++ % sounds.length;
        engine.playAt(sounds[i], next, 1);
        engine.playAt(sounds[i], next + bar / 2, 0.6);
        setTimeout(() => {
          if (run !== this.run) return;
          this.mark(i);
          this.player.choose(this.chords[i], { quiet: true });
        }, (next - now) * 1000);
        next += bar;
      }
    };
    plan();
    this.timer = setInterval(plan, 100);
  }

  stop() {
    this.run++;
    clearInterval(this.timer);
    if (this.playing) this.app.engine.stopReference();
    this.playing = false;
    $("prog-play").textContent = "Play it";
    if (this.player.practice) {
      this.player.practice = null;
      this.player.drawTrail();
      this.app.show();
    }
    this.mark(-1);
  }

  async playAlong() {
    this.stop();
    if (!this.app.engine.source) await this.app.startMic();
    scrollTo({ top: 0 });
    if (this.app.engine.source) this.player.startPractice(this.chords, (i) => this.mark(i));
  }
}

function placeOf(shape) {
  if (shape.keys) return ["Root position", "1st inversion", "2nd inversion", "3rd inversion", "4th inversion"][shape.turn];
  const pressed = shape.frets.filter((f) => f > 0);
  if (shape.frets.includes(0) && (!pressed.length || Math.max(...pressed) < 5)) return "Open";
  return `${shape.barre ? "Barre" : "Fret"} ${Math.min(...pressed)}`;
}
