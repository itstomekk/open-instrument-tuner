import { Engine } from "./engine.js";
import { PitchTracker, PitchSmoother, centsBetween } from "./dsp.js";
import { INSTRUMENTS, noteName, midiToFreq, parseTuning, findTarget, listeningRange, freqToMidi } from "./music.js";
import { StringView, HistoryView, SpectrumView, TapeView } from "./draw.js";
import { InstrumentView } from "./instrument.js";

const $ = (id) => document.getElementById(id);
const engine = new Engine();
const smoother = new PitchSmoother();
const stringView = new StringView($("string"));
const historyView = new HistoryView($("history"));
const spectrumView = new SpectrumView($("spectrum"));
const tapeView = new TapeView($("tape"));
const instrumentView = new InstrumentView($("instrument-view"));
const still = matchMedia("(prefers-reduced-motion: reduce)");

// ---------- settings ----------

const KEY = "open-instrument-tuner";
const settings = { instrument: "guitar", tuning: "standard", a4: 440, tolerance: 3, style: "english", device: "", custom: "D2 A2 D3 G3 B3 E4" };
try {
  Object.assign(settings, JSON.parse(localStorage.getItem(KEY) ?? "{}"));
} catch { /* private mode or damaged data: keep the defaults */ }
const query = new URLSearchParams(location.search);
for (const k of ["instrument", "tuning"]) if (query.has(k)) settings[k] = query.get(k);
if (query.has("a4")) settings.a4 = Number(query.get("a4"));
if (!(settings.a4 >= 400 && settings.a4 <= 480)) settings.a4 = 440;
const save = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch { /* nothing to do */ }
};

let tuning;
let locked = null;
let done = new Set();

function loadTuning() {
  const instrument = INSTRUMENTS.find((i) => i.id === settings.instrument) ?? INSTRUMENTS[0];
  settings.instrument = instrument.id;
  tuning = instrument.tunings.find((t) => t.id === settings.tuning) ?? instrument.tunings[0];
  settings.tuning = tuning.id;
  if (instrument.id === "custom") tuning = { ...tuning, notes: parseTuning(settings.custom) ?? tuning.notes };
  $("instrument").value = instrument.id;
  $("tuning").replaceChildren(...instrument.tunings.map((t) => new Option(t.label, t.id, false, t.id === tuning.id)));
  $("tuning").parentElement.hidden = instrument.tunings.length < 2;
  locked = null;
  done = new Set();
  instrumentView.build(instrument.id, instrument.label, tuning.notes);
  forget();
  buildStrings();
  save();
  updateDemo();
}

const shown = (midi) => noteName(midi + (tuning.transpose ?? 0), { style: settings.style, accidental: tuning.accidental });

// ---------- strings ----------

function buildStrings() {
  const notes = tuning.notes ?? [];
  $("strings-section").hidden = notes.length === 0;
  $("strings").replaceChildren(
    ...notes.map((midi, i) => {
      const { name, octave } = shown(midi);
      const box = document.createElement("div");
      box.className = "one";
      const pick = document.createElement("button");
      pick.type = "button";
      pick.className = "pick";
      pick.append(name, Object.assign(document.createElement("small"), { textContent: octave }));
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
  markStrings();
}

function markStrings(current = null) {
  [...$("strings").children].forEach((box, i) => {
    const { name, octave } = shown(tuning.notes[i]);
    box.classList.toggle("current", i === current);
    box.classList.toggle("locked", i === locked);
    box.classList.toggle("done", done.has(i));
    const pick = box.firstChild;
    pick.setAttribute("aria-pressed", String(i === locked));
    pick.setAttribute("aria-label", `${name}${octave}${done.has(i) ? ", in tune" : ""}`);
  });
  const all = done.size > 0 && done.size === tuning.notes?.length;
  $("string-hint").textContent = all
    ? "All strings are in tune. Check the first one again, because tightening the others can pull it down."
    : locked === null
      ? "The string is picked for you. Tap one to stay on it."
      : `Staying on ${shown(tuning.notes[locked]).name}. Tap it again to pick automatically.`;
}

function lock(i) {
  locked = i;
  forget();
  markStrings();
  updateDemo();
}

let playing = null;
async function play(i) {
  const boxes = [...$("strings").children];
  boxes.forEach((b) => b.classList.remove("playing"));
  if (playing === i) {
    playing = null;
    engine.stopReference();
    return;
  }
  playing = i;
  boxes[i].classList.add("playing");
  forget();
  try {
    const freq = midiToFreq(tuning.notes[i], settings.a4);
    await engine.playReference(freq);
  } catch (error) {
    explain(error);
  }
  if (playing === i) {
    playing = null;
    boxes[i].classList.remove("playing");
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
  $("verdict").textContent = text[0];
  $("detail").textContent = text[1];
}

async function start(kind) {
  $("mic").disabled = $("demo").disabled = true;
  try {
    if (kind === "mic") {
      try {
        await engine.startMic(settings.device);
      } catch (error) {
        // The saved microphone may be unplugged: fall back to the default one.
        if (!settings.device || !["OverconstrainedError", "NotFoundError"].includes(error.name)) throw error;
        settings.device = "";
        await engine.startMic();
      }
      listDevices();
    } else {
      await engine.startDemo(demoFreq(), Number($("peg-input").value));
      updateDemo(); // the string or the peg may have changed while the audio started
    }
    tracker = new PitchTracker(engine.sampleRate);
    frame = new Float32Array(tracker.length);
    $("start").hidden = true;
    $("running").hidden = false;
    $("peg").hidden = kind !== "demo";
    forget();
    keepAwake();
  } catch (error) {
    engine.stop();
    explain(error);
  } finally {
    $("mic").disabled = $("demo").disabled = false;
  }
}

function stop() {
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

const demoFreq = () => midiToFreq(tuning.notes?.[locked ?? Math.min(1, tuning.notes.length - 1)] ?? 69, settings.a4);
const updateDemo = () => engine.setDemo(demoFreq(), Number($("peg-input").value));

// ---------- the reading ----------

const FRESH = 1600; // after this long without sound the answer is called "last heard"
let reading = null; // { freq, target, midi, index, cents, state, at }
let inTuneSince = null;
let analysedAt = 0;

function forget() {
  smoother.reset();
  if (tracker) tracker.last = null;
  reading = null;
  inTuneSince = null;
  historyView.clear();
  show();
}

function listen(now) {
  if (!engine.source || now < engine.quietUntil) return;
  if (engine.written - analysedAt < 1024 * (engine.sampleRate / 48000)) return;
  if (!engine.latest(frame)) return;
  analysedAt = engine.written;

  const found = tracker.analyse(frame, listeningRange(tuning.notes, settings.a4));
  if (!found.freq) {
    if (reading && now - reading.at > 250) {
      smoother.reset();
      inTuneSince = null;
    }
    // The answer stays until the next note, so there is time to reach for the peg.
    if (reading && !reading.old && now - reading.at > FRESH) {
      reading.old = true;
      show();
    }
    return;
  }
  const freq = smoother.push(found.freq);
  if (!freq) return;
  const hit = findTarget(freq, tuning.notes, settings.a4, locked);
  const cents = centsBetween(hit.freq, hit.target);
  // A little slack on the way out stops the colour from flickering at the limit.
  const limit = settings.tolerance + (reading?.state === "good" && reading.midi === hit.midi ? 1 : 0);
  const state = Math.abs(cents) <= limit ? "good" : cents < 0 ? "flat" : "sharp";
  if (state !== "good" || reading?.midi !== hit.midi) inTuneSince = null;
  if (state === "good") inTuneSince ??= now;
  if (hit.index !== null && inTuneSince !== null && now - inTuneSince > 600) done.add(hit.index);
  reading = { ...hit, cents, state, at: now };
  historyView.push(now, cents, state);
  show();
}

const setText = (el, text) => {
  if (el.textContent !== text) el.textContent = text;
};

function describe({ cents, state, old }) {
  const strings = Boolean(tuning.notes?.length);
  const size = Math.abs(cents);
  const amount = size >= 100 ? `${(size / 100).toFixed(1)} semitones` : `${Math.round(size)} ${Math.round(size) === 1 ? "cent" : "cents"}`;
  if (old && state !== "good") return [state === "flat" ? "↑ Tune up" : "↓ Tune down", `Last heard ${amount} too ${state === "flat" ? "low" : "high"}. Turn a little, then play again.`];
  if (state === "good") return ["In tune", strings ? "Leave this one. Play the next string." : "Hold it there."];
  if (state === "flat") return ["↑ Tune up", strings ? `${amount} too low. Tighten the string.` : `${amount} too low.`];
  return ["↓ Tune down", strings ? `${amount} too high. Loosen the string.` : `${amount} too high.`];
}

function show() {
  document.body.dataset.state = reading?.state ?? "idle";
  $("note").parentElement.hidden = !reading && !engine.source;
  $("legend").hidden = !engine.source;
  $("needle").classList.toggle("live", Boolean(reading) && !reading.old);
  instrumentView.mark(reading ? reading.index : locked, reading?.state ?? null, reading ? reading.midi + (tuning.transpose ?? 0) : null);
  if (!reading) {
    setText($("note"), "–");
    setText($("accidental"), "");
    setText($("octave"), "");
    $("note").parentElement.classList.remove("long");
    setText($("hz"), "–");
    setText($("target"), locked === null || !tuning?.notes ? "–" : `${midiToFreq(tuning.notes[locked], settings.a4).toFixed(2)} Hz`);
    setText($("verdict"), engine.source ? "Listening" : "Ready to listen");
    setText($("detail"), engine.source
      ? tuning.notes?.length ? "Play one string and let it ring." : "Play or sing one long note."
      : "Turn on the microphone, then play one string at a time.");
    $("needle").style.left = "50%";
    if (tuning?.notes) markStrings();
    return;
  }
  const { name, octave } = shown(reading.midi);
  const sign = /[♯♭]/.exec(name)?.[0] ?? "";
  const letters = name.replace(sign, "");
  setText($("note"), letters);
  setText($("accidental"), sign);
  setText($("octave"), String(octave));
  $("note").parentElement.classList.toggle("long", letters.length > 1);
  const [verdict, detail] = describe(reading);
  setText($("verdict"), verdict);
  setText($("detail"), detail);
  setText($("hz"), `${reading.freq.toFixed(2)} Hz`);
  setText($("target"), `${reading.target.toFixed(2)} Hz`);
  $("needle").style.left = `${50 + Math.max(-50, Math.min(50, reading.cents))}%`;
  if (tuning.notes) markStrings(reading.index);
}

const tapeName = (midi) => {
  const { name, octave } = shown(midi);
  return name + octave;
};

function tick(now) {
  listen(now);
  const target = reading?.target ?? null;
  stringView.draw(engine, engine.source ? target : null, Boolean(reading) && now - reading.at < 400);
  historyView.draw(now, settings.tolerance);
  const live = Boolean(reading) && now - reading.at < 400;
  spectrumView.draw(engine, live ? reading.freq : null);
  instrumentView.animate(now, live, still.matches);
  tapeView.draw(reading ? freqToMidi(reading.freq, settings.a4) : null, reading?.midi, tapeName);
  requestAnimationFrame(tick);
}

// ---------- wiring ----------

$("instrument").replaceChildren(...INSTRUMENTS.map((i) => new Option(i.label, i.id)));
$("instrument").addEventListener("change", (e) => {
  settings.instrument = e.target.value;
  settings.tuning = "";
  loadTuning();
  if (settings.instrument === "custom") openSettings();
});
$("tuning").addEventListener("change", (e) => {
  settings.tuning = e.target.value;
  loadTuning();
});
$("mic").addEventListener("click", () => start("mic"));
$("demo").addEventListener("click", () => start("demo"));
$("stop").addEventListener("click", stop);
$("peg-input").addEventListener("input", updateDemo);
engine.onEnded = () => {
  stop();
  setText($("verdict"), "Microphone disconnected");
  setText($("detail"), "Connect it again, then turn it on.");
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
  for (const k of ["a4", "tolerance", "style", "device", "custom"]) $(k).value = settings[k];
  $("custom").removeAttribute("aria-invalid");
  $("settings").showModal();
  if (settings.instrument === "custom") $("custom").focus();
}
$("open-settings").addEventListener("click", openSettings);
$("a4").addEventListener("change", (e) => {
  const v = Number(e.target.value);
  if (v >= 400 && v <= 480) settings.a4 = v;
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
  buildStrings();
  save();
});
$("device").addEventListener("change", (e) => {
  settings.device = e.target.value;
  save();
  if (engine.source === "mic") start("mic");
});
$("custom").addEventListener("input", (e) => {
  const ok = parseTuning(e.target.value);
  e.target.setAttribute("aria-invalid", String(!ok));
  if (!ok) return;
  settings.custom = e.target.value;
  settings.instrument = "custom";
  loadTuning();
});

document.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || $("settings").open || /^(INPUT|SELECT|BUTTON|A)$/.test(e.target.tagName)) return;
  if (e.key === " ") {
    e.preventDefault();
    engine.source ? stop() : start("mic");
  } else if (/^[1-9]$/.test(e.key) && tuning.notes?.[e.key - 1] !== undefined) {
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
