// Line drawings of the instruments, seen from the front with the head on the right.
// The first string of a tuning is on top, as on a right-handed player facing you.

const W = 1000;
const MID = 160;

/** Smooth curve through points (Catmull-Rom as cubic Béziers), without the first "M". */
function curve(points) {
  let d = "";
  for (let i = 0; i < points.length - 1; i++) {
    const [p0, p1, p2, p3] = [points[i - 1] ?? points[i], points[i], points[i + 1], points[i + 2] ?? points[i + 1]];
    const c = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]];
    d += `C${c.map((v) => v.toFixed(1)).join(" ")}`;
  }
  return d;
}

/** Closed outline from runs of [x, half height]. Runs meet in sharp corners. */
function mirrored(runs) {
  const start = runs[0][0];
  const top = runs.map((run) => curve(run.map(([x, h]) => [x, MID - h]))).join("");
  const bottom = [...runs].reverse().map((run) => curve([...run].reverse().map(([x, h]) => [x, MID + h]))).join("");
  const end = runs.at(-1).at(-1);
  return `M${start[0]} ${MID - start[1]}${top}L${end[0]} ${MID + end[1]}${bottom}Z`;
}

const roundBody = (end, half) => mirrored([[
  [14, 0], [22, half * 0.62], [end * 0.2, half * 0.97], [end * 0.36, half * 0.93], [end * 0.58, half * 0.66],
  [end * 0.8, half * 0.76], [end * 0.95, half * 0.56], [end, 20],
]]);
const violinBody = (end, half, slope = 1) => mirrored([
  [[40, 0], [48, half * 0.6], [end * 0.24, half * 0.98], [end * 0.44, half * 0.86]],
  [[end * 0.44, half * 0.86], [end * 0.52, half * 0.58], [end * 0.62, half * 0.54], [end * 0.7, half * 0.7]],
  [[end * 0.7, half * 0.7], [end * 0.82, half * 0.76 * slope], [end * 0.95, half * 0.5 * slope], [end, 18]],
]);
const dropBody = (end, half) => mirrored([[[20, 0], [32, half * 0.66], [end * 0.36, half], [end * 0.66, half * 0.76], [end * 0.88, half * 0.36], [end, 22]]]);
const bassBody = `M34 160${curve([[34, 160], [52, 70], [150, 40], [262, 72], [352, 62], [452, 22], [476, 44], [420, 92], [404, 138]])}L404 184${
  curve([[404, 184], [416, 226], [440, 262], [410, 284], [330, 256], [250, 256], [150, 288], [54, 250], [34, 160]])}Z`;

const fHole = (x, y, flip) => `<path class="line" d="M${x - 34} ${y + 7 * flip}q-12 ${-12 * flip} 4 ${-14 * flip}q30 ${2 * flip} 56 ${-8 * flip}q18 ${-6 * flip} 8 ${-16 * flip}"/>`;
const fHoles = (x, gap) => fHole(x, MID - gap, 1) + fHole(x, MID + gap, -1);
const hole = (x, r) => `<circle class="dark" cx="${x}" cy="${MID}" r="${r}"/>`;
const tail = (x) => `<path class="dark" d="M44 ${MID - 8}L${x} ${MID - 24}V${MID + 24}L44 ${MID + 8}Z"/>`;

// body, details, x of bridge and nut, half width of the strings at both, frets,
// strings per course, and "side" when all pegs are in one row
const SHAPES = {
  guitar: { body: roundBody(420, 142), extra: hole(302, 44), bridge: 130, nut: 800, neck: 372, spread: [30, 20], frets: 17 },
  bass: { body: bassBody, extra: `<rect class="dark" x="196" y="116" width="22" height="88" rx="6"/><rect class="dark" x="282" y="116" width="22" height="88" rx="6"/>`, bridge: 96, nut: 816, neck: 366, spread: [30, 19], frets: 18, side: true },
  ukulele: { body: roundBody(470, 132), extra: hole(335, 42), bridge: 150, nut: 790, neck: 420, spread: [27, 21], frets: 12 },
  violin: { body: violinBody(520, 128), extra: tail(170) + fHoles(268, 62), bridge: 268, nut: 806, neck: 372, spread: [25, 13], bowed: true },
  viola: { body: violinBody(550, 136), extra: tail(180) + fHoles(284, 64), bridge: 284, nut: 806, neck: 392, spread: [25, 13], bowed: true },
  cello: { body: violinBody(560, 148), extra: `<path class="line" d="M0 160H40"/>` + tail(186) + fHoles(290, 68), bridge: 290, nut: 820, neck: 392, spread: [25, 13], bowed: true },
  "double-bass": { body: violinBody(590, 154, 0.8), extra: `<path class="line" d="M0 160H40"/>` + tail(192) + fHoles(300, 70), bridge: 300, nut: 826, neck: 410, spread: [25, 13], bowed: true },
  mandolin: { body: dropBody(480, 134), extra: `<ellipse class="dark" cx="330" cy="160" rx="26" ry="40"/>`, bridge: 180, nut: 780, neck: 400, spread: [25, 18], frets: 14, course: 2 },
  banjo: { body: mirrored([[[20, 0], [58, 94], [160, 140], [262, 94], [300, 0]]]), extra: `<circle class="line" cx="160" cy="160" r="122"/>`, bridge: 100, nut: 830, neck: 296, spread: [25, 18], frets: 19 },
  bouzouki: { body: dropBody(380, 132), extra: hole(268, 34), bridge: 120, nut: 820, neck: 330, spread: [25, 17], frets: 20, course: 2 },
};
// Waisted like a violin, with a round hole. Seven targets on ten strings: for each, its
// course, which strings of the pair it covers, and their pegs.
SHAPES.cuatro = {
  body: violinBody(500, 134), extra: hole(352, 38), bridge: 150, nut: 786, neck: 430, spread: [32, 23], frets: 14, courses: 5,
  layout: [[0, [-1], [0]], [0, [1], [1]], [1, [-1], [2]], [1, [1], [3]], [2, [-1, 1], [4, 5]], [3, [-1, 1], [6, 7]], [4, [-1, 1], [8, 9]]],
};
SHAPES.custom = SHAPES.guitar;

const line = (x1, y1, x2, y2, c = "line") => `<line class="${c}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;

export const SIGN = { flat: "↑", sharp: "↓", good: "✓", unsure: "?" };

export class InstrumentView {
  constructor(svg) {
    this.svg = svg;
    this.strings = [];
    this.keys = null;
    this.swing = 0;
  }

  build(id, label, notes, capo = 0) {
    this.current = undefined;
    this.svg.setAttribute("viewBox", `0 0 ${W} 320`);
    this.keys = null;
    this.strings = [];
    if (!notes?.length) return this.buildKeys();
    this.svg.setAttribute("aria-label", `${label}, ${notes.length} strings`);
    const s = SHAPES[id] ?? SHAPES.guitar;
    const double = s.course === 2;
    const layout = s.layout?.length === notes.length ? s.layout : notes.map((_, i) => [i, double ? [-1, 1] : [0], double ? [2 * i, 2 * i + 1] : [i]]);
    const n = layout.at(-1)[0] + 1; // courses side by side
    const all = layout.at(-1)[2].at(-1) + 1; // strings, and so pegs
    // The short fifth string of a banjo starts at a peg on the side of the neck.
    const short = id === "banjo" && n === 5;
    const nutHalf = Math.max(s.spread[1], n > 6 ? n * 3.6 : 0);
    const bridgeHalf = Math.max(s.spread[0], n > 6 ? n * 5 : 0);
    const place = (i, half) => (n === 1 ? MID : MID - half + (2 * half * i) / (n - 1));
    const headEnd = s.bowed ? 950 : 984;
    let out = `<path class="body" d="${s.body}"/>${s.extra}`;
    out += `<path class="neck" d="M${s.neck} ${MID - nutHalf - 11}L${s.nut} ${MID - nutHalf - 6}V${MID + nutHalf + 6}L${s.neck} ${MID + nutHalf + 11}Z"/>`;
    for (let f = 1; f <= (s.frets ?? 0); f++) {
      const x = s.bridge + (s.nut - s.bridge) / 2 ** (f / 12);
      if (x > s.neck + 4) out += line(x, MID - nutHalf - 7, x, MID + nutHalf + 7, "fret");
    }
    const h = nutHalf + 6;
    out += s.bowed
      ? `<path class="neck" d="M${s.nut} ${MID - h}L${headEnd - 30} ${MID - 11}a24 24 0 1 1 0 22L${s.nut} ${MID + h}Z"/><circle class="line" cx="${headEnd - 8}" cy="${MID}" r="9"/>`
      : `<path class="neck" d="M${s.nut} ${MID - h}L${s.nut + 26} ${MID - h - 14}H${headEnd}V${MID + h + 14}H${s.nut + 26}L${s.nut} ${MID + h}Z"/>`;
    out += line(s.nut, MID - h, s.nut, MID + h, "nut") + line(s.bridge, MID - bridgeHalf - 14, s.bridge, MID + bridgeHalf + 14, "nut");

    if (capo && s.frets) {
      const x = s.bridge + (s.nut - s.bridge) / 2 ** ((capo - 0.5) / 12);
      out += line(x, MID - nutHalf - 12, x, MID + nutHalf + 12, "capo");
    }

    const inHead = short ? all - 1 : all;
    const topRow = s.side ? inHead : Math.ceil(inHead / 2);
    const perRow = Math.max(topRow, inHead - topRow);
    const from = s.nut + (s.bowed ? 24 : 46);
    const step = ((s.bowed ? headEnd - 52 : headEnd - 22) - from) / Math.max(1, perRow - 1);
    const pegFor = (string) => {
      const k = short ? string - 1 : string;
      const top = k < topRow;
      const reach = s.bowed ? 46 : h + 40;
      const edge = s.bowed ? 10 : h + 14;
      return { x: from + (top ? k : inHead - 1 - k) * step, y: top ? MID - reach : MID + reach, edge: top ? MID - edge : MID + edge };
    };
    layout.forEach(([course, sides, strings], i) => {
      const onSide = short && i === 0;
      const nut = onSide ? s.bridge + (s.nut - s.bridge) / 2 ** (5 / 12) : s.nut;
      const pegs = onSide ? [{ x: nut + 8, y: MID - nutHalf - 34, edge: MID - nutHalf - 8 }] : strings.map(pegFor);
      // A target that is one string of a pair swings on its own line.
      const aside = sides.length === 1 ? sides[0] * 2.6 : 0;
      const y1 = place(course, bridgeHalf) + aside;
      const y2 = place(course, nutHalf) + aside;
      const thick = all > n ? 1.8 : n === 1 ? 2.5 : 3.6 - (2 * i) / (n - 1);
      let g = `<g class="s" data-i="${i}"><path class="blur" d=""/>`;
      pegs.forEach((peg, c) => {
        const o = pegs.length === 1 ? 0 : c ? 2.6 : -2.6;
        g += line(peg.x, peg.edge, peg.x, peg.y, "stem") + `<ellipse class="peg" cx="${peg.x}" cy="${peg.y}" rx="${Math.min(15, step * 0.4 || 15)}" ry="11"/>`;
        g += `<path class="string-line" stroke-width="${thick}" data-o="${o}" d="M${s.bridge} ${y1 + o}L${nut} ${y2 + o}"/>`;
        g += `<path class="string-line" stroke-width="1.8" d="M${nut} ${y2 + o}L${peg.x} ${peg.edge}"/>`;
      });
      const [peg] = pegs;
      g += `<text class="turn" x="${peg.x}" y="${peg.y < MID ? peg.y - 16 : peg.y + 48}"></text></g>`;
      out += g;
      this.strings.push({ x1: s.bridge, y1, x2: nut, y2 });
    });
    this.svg.innerHTML = out;
    [...this.svg.querySelectorAll(".s")].forEach((g, i) => {
      Object.assign(this.strings[i], { g, blur: g.querySelector(".blur"), lines: [...g.querySelectorAll("[data-o]")], turn: g.querySelector(".turn") });
    });
  }

  /** All 88 keys. `done` are the ones already in tune. */
  buildPiano() {
    this.current = undefined;
    this.strings = [];
    this.svg.setAttribute("viewBox", `0 0 ${W} 250`);
    this.svg.setAttribute("aria-label", "Piano keyboard with the current key marked");
    const width = (W - 8) / 52;
    let white = 0;
    let low = "";
    let high = "";
    for (let m = 21; m <= 108; m++) {
      const black = [1, 3, 6, 8, 10].includes(m % 12);
      if (black) high += `<rect class="key black" data-m="${m}" x="${4 + white * width - width * 0.32}" y="60" width="${width * 0.64}" height="104" rx="2"/>`;
      else low += `<rect class="key" data-m="${m}" x="${4 + white++ * width}" y="60" width="${width - 1.5}" height="172" rx="3"/>`;
    }
    this.svg.innerHTML = `${low}${high}<text class="turn" y="46"></text>`;
    this.piano = [...this.svg.querySelectorAll(".key")];
  }

  markPiano(midi, state, done) {
    const sign = this.svg.querySelector(".turn");
    sign.textContent = "";
    for (const key of this.piano) {
      const m = Number(key.dataset.m);
      key.classList.toggle("on", m === midi);
      key.classList.toggle("tuned", done.has(m - 21));
      if (m !== midi) continue;
      sign.textContent = SIGN[state] ?? "▾";
      sign.setAttribute("x", Math.min(W - 24, Math.max(24, Number(key.getAttribute("x")) + Number(key.getAttribute("width")) / 2)));
    }
  }

  /** No particular instrument: one octave of a keyboard. */
  buildKeys() {
    this.svg.setAttribute("aria-label", "One octave of a keyboard with the closest note marked");
    const white = [0, 2, 4, 5, 7, 9, 11];
    let out = "";
    white.forEach((k, i) => (out += `<rect class="key" data-k="${k}" x="${102 + i * 114}" y="14" width="110" height="292" rx="8"/>`));
    [[1, 1], [3, 2], [6, 4], [8, 5], [10, 6]].forEach(([k, i]) => (out += `<rect class="key black" data-k="${k}" x="${100 + i * 114 - 34}" y="14" width="68" height="176" rx="6"/>`));
    this.svg.innerHTML = out;
    this.keys = [...this.svg.querySelectorAll(".key")];
  }

  /** Marks the string or key. `state` is "flat", "sharp", "good" or null. */
  mark(index, state, midi) {
    if (this.keys) return this.press(midi === null ? [] : [midi]);
    if (this.current !== index) {
      const old = this.strings[this.current];
      if (old) this.bend(old, 0, 0);
      this.current = index;
    }
    this.markAll(this.strings.map((_, i) => (i === index ? SIGN[state] ?? "" : null)));
  }

  /** One sign per string; null leaves the string unmarked. */
  markAll(signs) {
    this.strings.forEach((s, i) => {
      s.g.classList.toggle("on", signs[i] !== null);
      const text = signs[i] ?? "";
      if (s.turn.textContent !== text) s.turn.textContent = text;
    });
  }

  /** Lights keys of the keyboard, whatever the octave. */
  press(notes) {
    const on = new Set(notes.map((m) => ((m % 12) + 12) % 12));
    for (const key of this.keys) key.classList.toggle("on", on.has(Number(key.dataset.k)));
  }

  bend(s, size, now) {
    const cx = (s.x1 + s.x2) / 2;
    const cy = (s.y1 + s.y2) / 2;
    const at = size * 2 * Math.sin(now / 18);
    for (const l of s.lines) {
      const o = Number(l.dataset.o);
      l.setAttribute("d", `M${s.x1} ${s.y1 + o}Q${cx} ${cy + o + at} ${s.x2} ${s.y2 + o}`);
    }
    s.blur.setAttribute("d", size < 0.3 ? "" : `M${s.x1} ${s.y1}Q${cx} ${cy - size * 2} ${s.x2} ${s.y2}Q${cx} ${cy + size * 2} ${s.x1} ${s.y1}Z`);
  }

  /** Called every frame: the marked string swings while it is heard. */
  animate(now, sounding, still) {
    const s = this.strings[this.current];
    if (!s) return;
    const before = this.swing;
    this.swing += ((sounding ? 13 : 0) - this.swing) * 0.08;
    if (this.swing < 0.3 && before < 0.3 && !sounding) return;
    this.bend(s, this.swing, still ? 0 : now);
  }
}

/** A chord box: strings upright, first string of the tuning on the left. */
export function drawChordBox(svg, { frets, barre }, names, label) {
  const n = frets.length;
  const pressed = frets.filter((f) => f > 0);
  const from = pressed.length && Math.max(...pressed) > 4 ? Math.min(...pressed) : 1;
  const rows = Math.max(4, pressed.length ? Math.max(...pressed) - from + 1 : 4);
  const gap = n > 1 ? 210 / (n - 1) : 0;
  const x = (i) => (n > 1 ? 60 + i * gap : 165);
  const top = 48;
  const step = 220 / rows;
  const y = (f) => top + (f - from + 0.5) * step;
  const r = Math.min(17, gap * 0.42 || 17, step * 0.42);
  let out = "";
  for (let i = 0; i < n; i++) out += line(x(i), top, x(i), top + rows * step, "grid");
  for (let f = 0; f <= rows; f++) out += line(x(0), top + f * step, x(n - 1), top + f * step, "grid");
  out += from === 1 ? line(x(0) - 2, top, x(n - 1) + 2, top, "nut") : `<text class="small" x="26" y="${y(from) + 8}">${from}</text>`;
  if (barre) out += `<rect class="dot" x="${x(barre.from) - r}" y="${y(barre.fret) - r}" width="${x(barre.to) - x(barre.from) + 2 * r}" height="${2 * r}" rx="${r}"/>`;
  frets.forEach((f, i) => {
    if (f === null || f === 0) out += `<text class="small" x="${x(i)}" y="34">${f === null ? "×" : "○"}</text>`;
    else if (!barre || f !== barre.fret) out += `<circle class="dot" cx="${x(i)}" cy="${y(f)}" r="${r}"/>`;
    out += `<text class="small" x="${x(i)}" y="302">${names[i]}</text>`;
  });
  svg.setAttribute("viewBox", "0 0 320 320");
  svg.setAttribute("aria-label", label);
  svg.innerHTML = out;
}
