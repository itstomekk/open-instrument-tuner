import { Engine } from "./engine.js";
import { PitchTracker, PitchSmoother, centsBetween } from "./dsp.js";
import { INSTRUMENTS, noteName, midiToFreq, parseTuning, findTarget, listeningRange, freqToMidi, formatTuning, retuning } from "./music.js";
import { StringView, HistoryView, SpectrumView, TapeView } from "./draw.js";
import { InstrumentView } from "./instrument.js";
import { ChordMode, StrumMode, FretMode, plural } from "./modes.js";
import { loudness } from "./chords.js";

const $ = (id) => document.getElementById(id);
const engine = new Engine();
const smoother = new PitchSmoother();
const stringView = new StringView($("string"));
const historyView = new HistoryView($("history"));
const spectrumView = new SpectrumView($("spectrum"));
const tapeView = new TapeView($("tape"));
const instrumentView = new InstrumentView($("instrument-view"));
const still = matchMedia("(prefers-reduced-motion: reduce)");

const setText = (el, text) => {
  if (el.textContent !== text) el.textContent = text;
};


// ---------- settings ----------

const KEY = "open-instrument-tuner";
const settings = {
  instrument: "guitar", tuning: "standard", a4: 440, tolerance: 3, style: "english", device: "",
  custom: "D2 A2 D3 G3 B3 E4", // the tuning being typed, always in English names
  saved: [], // [{ id, label, notes: "D2 A2 ..." }]
  capo: 0, guide: false,
  pianoDone: [], // keys already tuned: a piano takes more than one sitting
};
try {
  Object.assign(settings, JSON.parse(localStorage.getItem(KEY) ?? "{}"));
} catch { /* private mode or damaged data: keep the defaults */ }
if (!Array.isArray(settings.saved)) settings.saved = [];
if (!Array.isArray(settings.pianoDone)) settings.pianoDone = [];
const query = new URLSearchParams(location.search);

// A link shows its tuning without replacing the visitor's own choice, until they
// change something themselves.
const LINKED = ["instrument", "tuning", "a4", "capo"];
let own = null;
let shared = null;
if (["instrument", "tuning", "a4", "capo", "notes"].some((k) => query.has(k))) {
  own = Object.fromEntries(LINKED.map((k) => [k, settings[k]]));
  if (query.has("instrument")) [settings.instrument, settings.tuning] = [query.get("instrument"), ""];
  if (query.has("tuning")) settings.tuning = query.get("tuning");
  if (query.has("a4")) settings.a4 = Number(query.get("a4"));
  settings.capo = Number(query.get("capo") ?? 0);
  const notes = parseTuning((query.get("notes") ?? "").replaceAll("-", " "));
  if (notes) {
    shared = { id: "shared", label: (query.get("name") || "Shared tuning").slice(0, 40), notes };
    [settings.instrument, settings.tuning] = ["custom", "shared"];
  }
}
if (!(settings.a4 >= 400 && settings.a4 <= 480)) settings.a4 = 440;
if (!(Number.isInteger(settings.capo) && settings.capo >= 0 && settings.capo <= 9)) settings.capo = 0;
const save = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...settings, ...own }));
  } catch { /* nothing to do */ }
};
/** For changes the player makes to the tuning itself. */
const change = (values) => {
  own = null;
  Object.assign(settings, values);
};

let tuning; // with the capo already added to its notes
let locked = null;
let done = new Set();
let nextString = null; // step by step: { index, at }
let guideDone = false;
let turns = null; // semitones from the usual tuning, per string
let pianoOctave = 4; // the part of the piano shown as buttons

const PAIRED = new Set(["cuatro", "mandolin", "bouzouki"]);
const FRETTED = new Set(["guitar", "bass", "ukulele", "mandolin", "banjo", "bouzouki", "cuatro", "custom"]);

function tuningsOf(instrument) {
  if (instrument.id !== "custom") return instrument.tunings;
  const saved = settings.saved.map((t) => ({ ...t, notes: parseTuning(t.notes) })).filter((t) => t.notes);
  const typed = { id: "custom", label: "Typed in Settings", notes: parseTuning(settings.custom) ?? instrument.tunings[0].notes };
  return [...(shared ? [shared] : []), ...saved, typed];
}

function loadTuning() {
  const instrument = INSTRUMENTS.find((i) => i.id === settings.instrument) ?? INSTRUMENTS[0];
  settings.instrument = instrument.id;
  const tunings = tuningsOf(instrument);
  tuning = tunings.find((t) => t.id === settings.tuning) ?? tunings[0];
  settings.tuning = tuning.id;
  const fretted = FRETTED.has(instrument.id);
  if (!fretted) settings.capo = 0;
  if (tuning.notes) tuning = { ...tuning, notes: tuning.notes.map((m) => m + settings.capo) };
  $("instrument").value = instrument.id;
  $("tuning").replaceChildren();
  for (const t of tunings) {
    let box = $("tuning");
    if (t.group) {
      box = [...box.children].find((g) => g.label === t.group) ?? box.appendChild(Object.assign(document.createElement("optgroup"), { label: t.group }));
    }
    box.append(new Option(t.label, t.id, false, t.id === tuning.id));
  }
  turns = retuning(instrument, { ...tuning, notes: tuning.notes?.map((m) => m - settings.capo) });
  $("tuning").parentElement.hidden = tunings.length < 2;
  $("capo").value = settings.capo;
  $("capo").parentElement.hidden = !fretted;
  $("guide").checked = settings.guide;
  $("tab-strum").hidden = !(tuning.notes?.length >= 3) || Boolean(tuning.piano);
  $("tab-fret").hidden = !fretted;
  if ($(`tab-${mode}`).hidden) mode = "tune";
  done = new Set(tuning.piano ? settings.pianoDone : []);
  guideDone = false;
  nextString = null;
  locked = firstStep();
  pianoOctave = tuning.piano ? octaveOf(locked ?? 48) : 4;
  if (tuning.piano) instrumentView.buildPiano();
  else instrumentView.build(instrument.id, instrument.label, tuning.notes, settings.capo);
  buildStrings();
  setMode(mode);
  save();
}

/** The order for step by step. On a piano: from the low middle up, then down. */
function order() {
  const all = tuning.notes.map((_, i) => i);
  return tuning.piano ? [...all.slice(27), ...all.slice(0, 27).reverse()] : all;
}
function firstStep() {
  if (!settings.guide || mode !== "tune" || !tuning.notes?.length) return null;
  return order().find((i) => !done.has(i)) ?? order()[0];
}

const shown = (midi) => noteName(midi + (tuning.transpose ?? 0), { style: settings.style, accidental: tuning.accidental });

// ---------- modes ----------

let mode = ["chords", "strum", "fret"].includes(query.get("mode")) ? query.get("mode") : "tune";
let level = 0;
const app = {
  engine, settings, shown, lock,
  tuning: () => tuning,
  notes: () => tuning.notes ?? [],
  locked: () => locked,
  level: () => level,
  show: () => show(),
  hear: (freqs) => hear(freqs),
  startMic: () => start("mic"),
  tuneString(i) {
    setMode("tune");
    lock(i);
    scrollTo({ top: 0, behavior: still.matches ? "auto" : "smooth" });
  },
};
const modes = { chords: new ChordMode(app), strum: new StrumMode(app), fret: new FretMode(app) };

function setMode(name) {
  const before = mode;
  mode = name;
  if (before !== name) locked = firstStep();
  document.body.dataset.mode = mode;
  for (const m of ["tune", "chords", "strum", "fret"]) {
    $(`tab-${m}`).setAttribute("aria-pressed", String(m === mode));
    $(`view-${m}`).hidden = m !== mode;
  }
  $("diagram").toggleAttribute("hidden", mode !== "chords");
  $("instrument-view").toggleAttribute("hidden", mode === "chords");
  $("strings-section").hidden = !tuning.notes?.length || mode !== "tune";
  $("history-panel").hidden = mode !== "tune";
  $("book").hidden = mode !== "chords";
  if (mode !== "chords") modes.chords.book.stop();
  $("peg").hidden = engine.source !== "demo" || mode !== "tune";
  modes[mode]?.enter();
  forget();
  if (engine.source === "demo") start("demo");
}

// ---------- strings ----------

function octaveOf(i) {
  return Math.floor(Math.round(tuning.notes[i]) / 12) - 1;
}
/** Indexes of the strings that have a button: all, or one octave of a piano. */
function visible() {
  return (tuning.notes ?? []).map((_, i) => i).filter((i) => !tuning.piano || octaveOf(i) === pianoOctave);
}

function turnTo(next) {
  pianoOctave = Math.max(0, Math.min(8, next));
  buildStrings();
}

function buildStrings() {
  $("octaves").hidden = !tuning.piano;
  $("restart-piano").hidden = !tuning.piano;
  $("strings").classList.toggle("keys", Boolean(tuning.piano));
  setText($("octave-name"), `Octave ${pianoOctave}`);
  $("octave-down").disabled = pianoOctave <= 0;
  $("octave-up").disabled = pianoOctave >= 8;
  $("strings").replaceChildren(
    ...visible().map((i) => {
      const midi = tuning.notes[i];
      const { name, octave } = shown(midi);
      const box = document.createElement("div");
      box.className = "one";
      box.dataset.i = i;
      const pick = document.createElement("button");
      pick.type = "button";
      pick.className = "pick";
      pick.append(name, Object.assign(document.createElement("small"), { textContent: tuning.pairs?.includes(i) ? `${octave} ×2` : octave }));
      pick.addEventListener("click", () => lock(locked === i ? null : i));
      const hear = document.createElement("button");
      hear.type = "button";
      hear.className = "hear";
      hear.textContent = "Hear";
      hear.setAttribute("aria-label", `Hear ${name}${octave}`);
      hear.addEventListener("click", () => play(i));
      box.append(pick, hear);
      return box;
    }),
  );
  $("retune").hidden = !turns;
  if (turns) setText($("retune"), describeTurns());
  markStrings();
}

/** "From standard: E2 down 2 to D2." */
function describeTurns() {
  const moved = turns.map((t, i) => {
    const now = tuning.notes[i] - settings.capo;
    return t && `${nameOf(now - t)} ${t < 0 ? "down" : "up"} ${Math.abs(t)} to ${nameOf(now)}`;
  }).filter(Boolean);
  const same = turns.every((t) => t === turns[0]);
  const text = same ? `From standard: every string ${turns[0] < 0 ? "down" : "up"} ${Math.abs(turns[0])}.` : `From standard, in half steps: ${moved.join(", ")}.`;
  const risk = Math.max(...turns) >= 2 ? " Strings that go up get tighter and can snap: check that yours allow it." : Math.min(...turns) <= -4 ? " Thicker strings help, because these get slack." : "";
  return text + risk;
}

function markStrings(current = null) {
  [...$("strings").children].forEach((box) => {
    const i = Number(box.dataset.i);
    const { name, octave } = shown(tuning.notes[i]);
    box.classList.toggle("current", i === current);
    box.classList.toggle("locked", i === locked);
    box.classList.toggle("done", done.has(i));
    const pick = box.firstChild;
    pick.setAttribute("aria-pressed", String(i === locked));
    pick.setAttribute("aria-label", `${name}${octave}${done.has(i) ? ", in tune" : ""}`);
  });
  const all = done.size > 0 && done.size === tuning.notes?.length;
  const name = locked === null ? "" : shown(tuning.notes[locked]).name;
  $("next-key").hidden = !(tuning.piano && settings.guide && locked !== null);
  if (tuning.piano) {
    setText($("string-hint"), all
      ? "All 88 keys are done."
      : locked === null
        ? `${done.size} of 88 keys done. Tap a key to stay on it: the highest keys need that.`
        : `${done.size} of 88 keys done. Staying on ${nameOf(tuning.notes[locked])}. Mute the other strings of this key with a wedge.`);
    $("to-strum").hidden = true;
    return;
  }
  setText($("string-hint"), all
    ? "All strings are in tune. Tightening one can pull the others down, so check them with one strum."
    : settings.guide && locked !== null
      ? `Step ${locked + 1} of ${tuning.notes.length}: play the ${name} string.`
      : locked === null
        ? `The string is picked for you. Tap one to stay on it.${PAIRED.has(settings.instrument) ? " Mute one string of a pair while you tune the other." : ""}`
        : `Staying on ${name}. Tap it again to pick automatically.`);
  $("to-strum").hidden = !all || $("tab-strum").hidden;
}

function lock(i) {
  locked = i;
  nextString = null;
  guideDone = false;
  if (tuning.piano && i !== null && octaveOf(i) !== pianoOctave) turnTo(octaveOf(i));
  forget();
  markStrings();
  updateDemo();
}

/** Plays reference notes; the page does not listen to itself meanwhile. */
async function hear(freqs) {
  forget();
  try {
    await engine.playReference(freqs);
  } catch (error) {
    explain(error);
  }
}

let playing = null;
async function play(i) {
  const box = $("strings").querySelector(`[data-i="${i}"]`);
  for (const b of $("strings").children) b.classList.remove("playing");
  if (playing === i) {
    playing = null;
    engine.stopReference();
    return;
  }
  playing = i;
  box.classList.add("playing");
  await hear([midiToFreq(tuning.notes[i], settings.a4)]);
  if (playing === i) {
    playing = null;
    box.classList.remove("playing");
  }
}

// ---------- start and stop ----------

let tracker = null;
let frame = null;
let wake = null;

function explain(error) {
  const text = {
    NotAllowedError: ["Microphone is blocked", "Allow the microphone for this page in the browser's address bar, then try again."],
    NotFoundError: ["No microphone found", "Connect one, then try again."],
    NotReadableError: ["Microphone is busy", "Another app may be using it. Close that app, then try again."],
    OverconstrainedError: ["That microphone is gone", "Choose another one in Settings, then try again."],
    NotSupportedError: ["This browser cannot listen", "Open the page over HTTPS in a current version of Chrome, Edge, Firefox or Safari."],
  }[error.name] ?? ["The tuner could not start", "Reload the page and try again."];
  console.error(error);
  announce(text[0], text[1]);
}

function announce(verdict, detail) {
  setText($("verdict"), verdict);
  setText($("detail"), detail);
  setText($("spoken"), `${verdict}. ${detail}`);
}

let startNumber = 0; // a newer start, or Stop, cancels an older one that still waits
async function start(kind) {
  const mine = ++startNumber;
  const wanted = () => mine === startNumber;
  $("mic").disabled = $("demo").disabled = true;
  try {
    if (kind === "mic") {
      try {
        await engine.startMic(settings.device, wanted);
      } catch (error) {
        // The saved microphone may be unplugged: fall back to the default one.
        if (!settings.device || !["OverconstrainedError", "NotFoundError"].includes(error.name)) throw error;
        settings.device = "";
        await engine.startMic("", wanted);
      }
      listDevices();
    } else {
      await engine.startDemo((k) => modes[mode]?.demo(k) ?? [{ freq: demoFreq(), cents: Number($("peg-input").value) }], wanted);
      updateDemo(); // the string or the peg may have changed while the audio started
    }
    tracker = new PitchTracker(engine.sampleRate);
    frame = new Float32Array(tracker.length);
    $("start").hidden = true;
    $("running").hidden = false;
    $("peg").hidden = kind !== "demo" || mode !== "tune";
    forget();
    keepAwake();
  } catch (error) {
    if (!wanted()) return;
    stop();
    explain(error);
  } finally {
    if (wanted()) $("mic").disabled = $("demo").disabled = false;
  }
}

function stop() {
  modes.chords.book.stop();
  startNumber++;
  $("mic").disabled = $("demo").disabled = false;
  engine.stop();
  wake?.release().catch(() => {});
  wake = null;
  $("start").hidden = false;
  $("running").hidden = true;
  forget();
}

async function keepAwake() {
  try {
    wake = await navigator.wakeLock?.request("screen");
  } catch { /* battery saver: the screen may dim */ }
}

async function listDevices() {
  const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "audioinput" && d.deviceId && d.deviceId !== "default");
  $("device").replaceChildren(new Option("Default", ""), ...list.map((d, i) => new Option(d.label || `Microphone ${i + 1}`, d.deviceId)));
  $("device").value = settings.device;
}

const demoFreq = () => midiToFreq(tuning.notes?.[locked ?? (tuning.piano ? 48 : Math.min(1, tuning.notes.length - 1))] ?? 69, settings.a4);
const updateDemo = () => mode === "tune" && engine.setDemo(demoFreq(), Number($("peg-input").value));

// ---------- the reading ----------

const FRESH = 1600; // after this long without sound the answer is called "last heard"
let reading = null; // { freq, target, midi, index, cents, state, at }
let inTuneSince = null;
let offSince = null;
let analysedAt = 0;
let startedAt = 0;
let before = null; // the pluck before this one: { midi, cents }

function onePianoKey() {
  return Boolean(tuning?.piano) && locked !== null && mode === "tune";
}

/** What to listen for. A chosen piano key needs no more than its neighbourhood. */
function range() {
  if (!onePianoKey()) return listeningRange(tuning.notes, settings.a4, locked);
  const f = midiToFreq(tuning.notes[locked], settings.a4);
  return { min: f / 1.6, max: f * 1.6 };
}

function forget() {
  smoother.reset();
  if (tracker) tracker.last = null;
  reading = null;
  inTuneSince = offSince = null;
  before = null;
  engine.focus(onePianoKey() ? midiToFreq(tuning.notes[locked], settings.a4) : null);
  stringView.ghost = null;
  startedAt = performance.now();
  historyView.clear();
  show();
}

// ---------- hearing a new pluck ----------

const recent = new Float32Array(1024);
let levels = [];
let struckAt = 0;
let settledAt = 0;
let signal = 0; // how far the last pluck stood out from the room
function struck(now) {
  engine.latest(recent);
  level = loudness(recent);
  const quietest = Math.min(...levels, Infinity);
  levels = [...levels, level].slice(-5);
  if (level < 0.004 || level < quietest * 2 || now - struckAt < 300) return false;
  struckAt = now;
  return true;
}

function onStrike(now) {
  signal = 0;
  tracker.last = null;
  modes[mode]?.strike(now);
  if (mode !== "tune") return;
  // The analysis looks back 170 ms. Until that is all new sound, two plucks would
  // mix and could read as a note an octave lower.
  smoother.reset();
  // The highest piano keys fade within that time, and need only a short look back.
  settledAt = now + (onePianoKey() && tuning.notes[locked] > 83 ? 100 : 190);
  // Keep the last pluck as a pale trace, to see whether turning the peg helped.
  if (reading && !reading.either) {
    before = { midi: reading.midi, cents: reading.cents };
    stringView.remember(reading.target * (2 ** (reading.cents / 1200) - 1));
  }
}

function listen(now) {
  if (!engine.source) return;
  if (now < engine.quietUntil) {
    levels = [];
    return;
  }
  if (engine.written - analysedAt < 1024 * (engine.sampleRate / 48000)) return;
  if (!engine.latest(frame)) return;
  analysedAt = engine.written;
  if (struck(now)) onStrike(now);

  if (mode === "chords" || mode === "strum") {
    if (modes[mode].listen(now)) show();
    return;
  }
  if (mode === "tune" && now < settledAt) return;
  const found = tracker.analyse(frame, range());
  signal = Math.max(signal, tracker.quality);
  if (mode === "fret") {
    if (found.freq && modes.fret.hear(found.freq, now)) show();
    return;
  }
  if (!found.freq) {
    if (reading && now - reading.at > 250) {
      smoother.reset();
      inTuneSince = offSince = null;
    }
    // The answer stays until the next note, so there is time to reach for the peg.
    if (reading && !reading.old && now - reading.at > FRESH) {
      reading.old = true;
      show();
    }
    if (!reading) show();
    return;
  }
  const freq = smoother.push(found.freq);
  if (!freq) return;
  const hit = findTarget(freq, tuning.notes, settings.a4, locked);
  const cents = centsBetween(hit.freq, hit.target);
  // A little slack on the way out stops the colour from flickering at the limit.
  const limit = settings.tolerance + (reading?.state === "good" && reading.midi === hit.midi ? 1 : 0);
  const state = hit.either ? "unsure" : Math.abs(cents) <= limit ? "good" : cents < 0 ? "flat" : "sharp";
  if (state !== "good" || reading?.midi !== hit.midi) inTuneSince = null;
  if (state === "good" || state === "unsure" || reading?.midi !== hit.midi) offSince = null;
  if (state === "good") inTuneSince ??= now;
  else if (state !== "unsure") offSince ??= now;
  if (before && before.midi !== hit.midi) before = stringView.ghost = null;
  if (hit.index !== null && inTuneSince !== null && now - inTuneSince > (tuning.notes[hit.index] > 95 && tuning.piano ? 200 : 600) && !done.has(hit.index)) {
    done.add(hit.index);
    keepPiano();
    if (settings.guide && !tuning.piano) planNext(hit.index, now);
  }
  // A string that has slipped loses its tick.
  if (hit.index !== null && offSince !== null && now - offSince > 400) {
    if (done.delete(hit.index)) keepPiano();
    nextString = null;
    guideDone = false;
  }
  reading = { ...hit, cents, state, at: now };
  if (state !== "unsure") historyView.push(now, cents, state);
  show();
}

function keepPiano() {
  if (!tuning.piano) return;
  settings.pianoDone = [...done];
  save();
}

/** Step by step: after a short look at the green screen, on to the next string. */
function planNext(index, now) {
  const n = tuning.notes.length;
  for (let k = 1; k < n; k++) {
    const i = (index + k) % n;
    if (!done.has(i)) {
      nextString = { index: i, at: now + 1300 };
      return;
    }
  }
  guideDone = true;
}


const nameOf = (midi) => {
  const { name, octave } = shown(midi);
  return name + octave;
};

function describe({ cents, state, old, either, freq }) {
  const strings = Boolean(tuning.notes?.length);
  const what = tuning.piano ? "key" : "string";
  if (either) {
    const [a, b] = either.map((i) => nameOf(tuning.notes[i]));
    return ["Which string?", `This is between ${a} and ${b}. Tap the string you are playing.`];
  }
  const size = Math.abs(cents);
  const amount = size >= 100 ? `${(size / 100).toFixed(1)} semitones` : plural(Math.round(size));
  if (state === "good") {
    if (guideDone) return ["All in tune", "Every string is done. Check them together with one strum."];
    if (nextString) return ["In tune", `Good. Next: the ${shown(tuning.notes[nextString.index]).name} string.`];
    if (tuning.piano && locked !== null) return ["In tune", "Now match the other strings of this key to this one."];
    return ["In tune", old ? `Last heard in tune. Play the next ${what}.` : strings ? `Leave this one. Play the next ${what}.` : "Hold it there."];
  }
  const verdict = state === "flat" ? "↑ Tune up" : "↓ Tune down";
  const way = state === "flat" ? "low" : "high";
  if (locked !== null && size > 250 && !tuning.piano) {
    const other = tuning.notes.findIndex((m, i) => i !== locked && Math.abs(freqToMidi(freq, settings.a4) - m) < 0.6);
    if (other >= 0) return [verdict, `This sounds like the ${nameOf(tuning.notes[other])} string. Are you on ${nameOf(tuning.notes[locked])}?`];
  }
  if (old) return [verdict, `Last heard ${amount} too ${way}. Turn a little, then play again.`];
  return [verdict, `${amount} too ${way}.${strings ? (state === "flat" ? " Tighten the string." : " Loosen the string.") : ""}`];
}

/** The large note: letters, sign and octave apart, so that each can be set well. */
function setNote(name, octave = "") {
  const sign = /[♯♭]/.exec(name)?.[0] ?? "";
  const [letters, rest] = sign ? name.split(sign) : [name, ""];
  setText($("note"), letters + rest);
  setText($("accidental"), rest ? "" : sign);
  if (rest) setText($("note"), name);
  setText($("octave"), String(octave));
  $("note").parentElement.classList.toggle("long", $("note").textContent.length > 1);
}

function showMode() {
  const v = modes[mode].view();
  document.body.dataset.state = v.state;
  document.body.classList.toggle("bright", Boolean(v.bright));
  $("note").parentElement.hidden = !v.note;
  setNote(v.note ?? "–");
  announce(v.verdict, v.detail);
  if (mode === "strum") instrumentView.markAll(modes.strum.signs());
  if (mode === "fret") instrumentView.mark(v.index ?? null, v.state === "idle" ? null : v.state, null);
}

function show() {
  if (mode !== "tune") return showMode();
  document.body.classList.remove("bright");
  document.body.dataset.state = !reading || reading.state === "unsure" ? "idle" : reading.state;
  $("note").parentElement.hidden = (!reading && !engine.source) || Boolean(reading?.either);
  $("legend").hidden = !engine.source;
  const compare = before && reading && !reading.either && Math.abs(before.cents - reading.cents) >= 1;
  $("legend").classList.toggle("compare", Boolean(compare));
  const place = (c) => (Math.abs(c) < 0.5 ? "exactly on" : `${plural(Math.round(Math.abs(c)))} ${c < 0 ? "low" : "high"}`);
  setText($("legend"), compare
    ? `Dotted line: your last pluck, ${place(before.cents)}. Now ${place(reading.cents)}.`
    : "The string drifts left when it is too low and right when it is too high. In tune, it stands still.");
  if (stringView.ghost && !compare) stringView.hideGhost = true;
  else stringView.hideGhost = false;
  $("needle").classList.toggle("live", Boolean(reading) && !reading.old && !reading.either);
  const at = reading ? reading.index : locked;
  if (tuning?.piano) {
    instrumentView.markPiano(at === null ? null : 21 + at, reading?.state ?? null, done);
    // Show the octave being played, unless the player is holding on to a key.
    if (reading && locked === null && octaveOf(at) !== pianoOctave) turnTo(octaveOf(at));
  } else if (reading?.either) instrumentView.markAll(tuning.notes.map((_, i) => (reading.either.includes(i) ? "?" : null)));
  else instrumentView.mark(reading ? reading.index : locked, reading?.state ?? null, reading ? reading.midi + (tuning.transpose ?? 0) : null);
  if (!reading) {
    setNote("–");
    setText($("hz"), "–");
    setText($("target"), locked === null || !tuning?.notes ? "–" : `${midiToFreq(tuning.notes[locked], settings.a4).toFixed(2)} Hz`);
    const waiting = engine.source && performance.now() - startedAt > 5000;
    const string = locked === null ? null : shown(tuning.notes[locked]).name;
    announce(engine.source ? "Listening" : "Ready to listen", !engine.source
      ? "Turn on the microphone, then play one string at a time."
      : waiting && level < 0.0012
        ? "Very quiet. Move the microphone closer to the instrument."
        : waiting && level > 0.01
          ? "I hear sound but no clear note. Play one string and mute the others."
          : string ? `Play the ${string} ${tuning.piano ? "key" : "string"} and let it ring.`
            : tuning.notes?.length ? `Play one ${tuning.piano ? "key" : "string"} and let it ring.` : "Play or sing one long note.");
    $("needle").style.left = "50%";
    if (tuning?.notes) markStrings();
    return;
  }
  const { name, octave } = shown(reading.midi);
  setNote(name, octave);
  const [verdict, detail] = describe(reading);
  setText($("verdict"), verdict);
  setText($("detail"), detail);
  // Read aloud only when the answer changes, not with every cent.
  setText($("spoken"), reading.either ? `${verdict} ${detail}` : `${name}${octave}: ${{ good: "in tune", flat: "tune up", sharp: "tune down" }[reading.state]}`);
  setText($("hz"), `${reading.freq.toFixed(2)} Hz`);
  setText($("target"), reading.either ? "–" : `${reading.target.toFixed(2)} Hz`);
  $("needle").style.left = `${50 + (reading.either ? 0 : Math.max(-50, Math.min(50, reading.cents)))}%`;
  if (tuning.notes) markStrings(reading.either ? null : reading.index);
}

/** Shows whether the microphone hears the instrument well enough to be exact. */
function showSignal() {
  const on = engine.source === "mic" && (mode === "tune" || mode === "fret");
  $("signal").hidden = !on;
  setText($("mic-note"), engine.source === "mic" ? engine.micProblem : "");
  $("mic-note").hidden = !$("mic-note").textContent;
  if (!on) return;
  const heard = signal > 2 && reading;
  const bars = !heard ? 0 : signal > 25 ? 4 : signal > 10 ? 3 : signal > 4 ? 2 : 1;
  $("signal").dataset.bars = bars;
  setText($("signal-text"), ["Waiting for a note", "Weak: move closer", "Fair: closer is better", "Good signal", "Strong signal"][bars]);
}

function tick(now) {
  listen(now);
  showSignal();
  if (nextString && now > nextString.at) lock(nextString.index);
  const live = Boolean(reading) && now - reading.at < 400;
  if (mode === "tune") {
    stringView.draw(engine, engine.source ? reading?.target ?? null : null, live);
    historyView.draw(now, settings.tolerance);
    tapeView.draw(reading ? freqToMidi(reading.freq, settings.a4) : null, reading?.either || !reading ? null : Math.round(reading.midi), nameOf);
  }
  spectrumView.draw(engine, live ? reading.freq : null);
  instrumentView.animate(now, live, still.matches);
  requestAnimationFrame(tick);
}

// ---------- wiring ----------

$("instrument").replaceChildren(...INSTRUMENTS.map((i) => new Option(i.label, i.id)));
$("instrument").addEventListener("change", (e) => {
  change({ instrument: e.target.value, tuning: "", capo: 0 });
  loadTuning();
  if (settings.instrument === "custom" && settings.saved.length === 0) openSettings();
});
$("tuning").addEventListener("change", (e) => {
  change({ tuning: e.target.value });
  loadTuning();
});
for (let f = 0; f <= 9; f++) $("capo").append(new Option(f ? `Capo on fret ${f}` : "No capo", f));
$("capo").addEventListener("change", (e) => {
  change({ capo: Number(e.target.value) });
  loadTuning();
});
$("guide").addEventListener("change", (e) => {
  settings.guide = e.target.checked;
  save();
  if (!tuning.piano) done = new Set();
  lock(firstStep());
});
$("octave-down").addEventListener("click", () => turnTo(pianoOctave - 1));
$("octave-up").addEventListener("click", () => turnTo(pianoOctave + 1));
$("next-key").addEventListener("click", () => {
  const keys = order();
  const from = keys.indexOf(locked);
  lock([...keys.slice(from + 1), ...keys.slice(0, from)].find((i) => !done.has(i)) ?? keys[(from + 1) % keys.length]);
});
$("restart-piano").addEventListener("click", () => {
  if (!confirm("Clear the ticks of all piano keys?")) return;
  done = new Set();
  keepPiano();
  lock(firstStep());
});
for (const m of ["tune", "chords", "strum", "fret"]) $(`tab-${m}`).addEventListener("click", () => setMode(m));
$("to-strum").addEventListener("click", () => {
  setMode("strum");
  scrollTo({ top: 0, behavior: still.matches ? "auto" : "smooth" });
});
$("copy-link").addEventListener("click", async () => {
  const link = new URL(location.pathname, location.origin);
  if (settings.instrument === "custom") {
    link.searchParams.set("notes", formatTuning(tuning.notes.map((m) => m - settings.capo)).replaceAll(" ", "-"));
    if (!["custom", "shared"].includes(tuning.id) || tuning.id === "shared") link.searchParams.set("name", tuning.label);
  } else {
    link.searchParams.set("instrument", settings.instrument);
    link.searchParams.set("tuning", tuning.id);
  }
  if (settings.a4 !== 440) link.searchParams.set("a4", settings.a4);
  if (settings.capo) link.searchParams.set("capo", settings.capo);
  try {
    await navigator.clipboard.writeText(link);
    setText($("copy-link"), "Link copied");
    setTimeout(() => setText($("copy-link"), "Copy link to this tuning"), 2000);
  } catch {
    prompt("Copy this link:", link);
  }
});
$("mic").addEventListener("click", () => start("mic"));
$("demo").addEventListener("click", () => start("demo"));
$("stop").addEventListener("click", stop);
$("peg-input").addEventListener("input", updateDemo);
engine.onEnded = () => {
  stop();
  announce("Microphone disconnected", "Connect it again, then turn it on.");
};

for (let c = -50; c <= 50; c += 5) {
  const at = `${50 + c}%`;
  const tick = document.createElement("i");
  tick.style.left = at;
  if (c % 25 === 0) {
    tick.className = "big";
    const label = document.createElement("b");
    label.style.left = at;
    label.textContent = c > 0 ? `+${c}` : c < 0 ? `−${-c}` : "0";
    $("ticks").append(label);
  }
  $("ticks").append(tick);
}
const drawZone = () => ($("zone").style.width = `${2 * settings.tolerance}%`);

function openSettings() {
  for (const k of ["a4", "tolerance", "style", "device"]) $(k).value = settings[k];
  fillCustom();
  $("settings").showModal();
  if (settings.instrument === "custom") $("custom").focus();
}
/** Shows the current own tuning in the player's note names. */
function fillCustom() {
  const current = settings.instrument === "custom" ? tuning.notes.map((m) => m - settings.capo) : parseTuning(settings.custom);
  $("custom").value = formatTuning(current, settings.style);
  $("custom").removeAttribute("aria-invalid");
  $("custom-name").value = settings.instrument === "custom" && tuning.id !== "custom" ? tuning.label : "";
  setText($("custom-help"), `Notes with octave numbers, for example ${formatTuning([38, 45, 50, 55, 57, 62], settings.style)}.${settings.style === "german" ? " B is B flat and H is B natural." : ""}`);
  $("delete-tuning").hidden = !settings.saved.some((t) => settings.instrument === "custom" && t.id === tuning.id);
  setText($("custom-note"), "");
}
$("save-tuning").addEventListener("click", () => {
  const notes = parseTuning($("custom").value, settings.style);
  const label = $("custom-name").value.trim().slice(0, 40);
  if (!notes || !label) {
    setText($("custom-note"), notes ? "Give the tuning a name first." : "Check the notes first.");
    return;
  }
  const old = settings.saved.find((t) => t.label === label);
  const item = { id: old?.id ?? `own-${Date.now()}`, label, notes: formatTuning(notes) };
  settings.saved = old ? settings.saved.map((t) => (t === old ? item : t)) : [...settings.saved, item];
  change({ instrument: "custom", tuning: item.id });
  loadTuning();
  fillCustom();
  setText($("custom-note"), `Saved as “${label}”.`);
});
$("delete-tuning").addEventListener("click", () => {
  const { label } = tuning;
  settings.saved = settings.saved.filter((t) => t.id !== tuning.id);
  change({ tuning: "" });
  loadTuning();
  fillCustom();
  setText($("custom-note"), `Deleted “${label}”.`);
});
$("open-settings").addEventListener("click", openSettings);
$("a4").addEventListener("change", (e) => {
  const v = Number(e.target.value);
  if (v >= 400 && v <= 480) change({ a4: v });
  e.target.value = settings.a4;
  loadTuning();
});
$("tolerance").addEventListener("change", (e) => {
  settings.tolerance = Number(e.target.value);
  drawZone();
  save();
});
$("style").addEventListener("change", (e) => {
  settings.style = e.target.value;
  loadTuning();
  fillCustom();
});
$("device").addEventListener("change", (e) => {
  settings.device = e.target.value;
  save();
  if (engine.source === "mic") start("mic");
});
$("custom").addEventListener("input", (e) => {
  const notes = parseTuning(e.target.value, settings.style);
  e.target.setAttribute("aria-invalid", String(!notes));
  if (!notes) return;
  change({ custom: formatTuning(notes), instrument: "custom", tuning: "custom" });
  loadTuning();
});

document.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || $("settings").open || /^(INPUT|SELECT|BUTTON|A)$/.test(e.target.tagName)) return;
  if (e.key === " ") {
    e.preventDefault();
    engine.source ? stop() : start("mic");
  } else if ((mode === "tune" || mode === "fret") && !tuning.piano && /^[1-9]$/.test(e.key) && tuning.notes?.[e.key - 1] !== undefined) {
    lock(locked === e.key - 1 ? null : e.key - 1);
  }
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible" || !engine.source) return;
  engine.ctx.resume();
  keepAwake();
});

loadTuning();
drawZone();
requestAnimationFrame(tick);

if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js");
