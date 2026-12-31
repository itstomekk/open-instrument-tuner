"""Browser test. Feeds sound files into Chromium's fake microphone, so the real path
(getUserMedia, AudioWorklet, analysis, page) is exercised.

    python test/browser_test.py [url] [--shots DIR]

Without a url it serves docs/ itself. Needs: pip install playwright && playwright install chromium
"""
import argparse, functools, http.server, math, pathlib, struct, tempfile, threading, wave
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
parser = argparse.ArgumentParser()
parser.add_argument("url", nargs="?")
parser.add_argument("--shots")
args = parser.parse_args()


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


if not args.url:
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT / "docs")))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    args.url = f"http://127.0.0.1:{server.server_port}/"
tmp = pathlib.Path(tempfile.mkdtemp())
shots = pathlib.Path(args.shots) if args.shots else None
failures = []


def check(name, ok, info=""):
    print("PASS" if ok else "FAIL", name, info)
    if not ok:
        failures.append(name)


def string_wav(freq, seconds=6, rate=48000, silence=0):
    """A plucked tone with 10 overtones. Whole periods only, so the loop has no click."""
    path = tmp / f"{freq:.3f}-{silence}.wav"
    n = int(rate * seconds)
    parts = [(h, 0.25 / h, h * 1.1) for h in range(1, 11)]
    data = bytearray()
    for i in range(n):
        t = i / rate
        v = sum(a * math.exp(-t * 0.25 * h) * math.sin(2 * math.pi * freq * h * t + p) for h, a, p in parts)
        data += struct.pack("<h", int(max(-1, min(1, v)) * 32000))
    data += bytes(2 * rate * silence)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1), w.setsampwidth(2), w.setframerate(rate), w.writeframes(bytes(data))
    return path


READ = """() => ({state: document.body.dataset.state, note: note.textContent + accidental.textContent + octave.textContent,
  verdict: verdict.textContent, detail: detail.textContent, hz: parseFloat(hz.textContent)})"""


def errors_of(page):
    found = []
    page.on("pageerror", lambda e: found.append(str(e)))
    page.on("console", lambda m: found.append(m.text) if m.type == "error" else None)
    return found


with sync_playwright() as p:
    cents = lambda f, c: f * 2 ** (c / 1200)
    for label, query, freq, state, note in [
        ("guitar A 20 cents flat", "", cents(110, -20), "flat", "A2"),
        ("guitar low E 15 cents sharp", "", cents(82.4069, 15), "sharp", "E2"),
        ("guitar B in tune", "", 246.9417, "good", "B3"),
        ("bass low B 25 cents flat", "?instrument=bass&tuning=five", cents(30.8677, -25), "flat", "B0"),
        ("violin E 12 cents sharp", "?instrument=violin", cents(659.2551, 12), "sharp", "E5"),
        ("chromatic F sharp in tune, A4 = 442", "?instrument=chromatic&a4=442", 369.9944 * 442 / 440, "good", "F♯4"),
    ]:
        browser = p.chromium.launch(args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
                                          f"--use-file-for-fake-audio-capture={string_wav(freq)}"])
        page = browser.new_page()
        errors = errors_of(page)
        page.goto(args.url + query)
        page.click("#mic")
        page.wait_for_function("document.body.dataset.state !== 'idle'", timeout=15000)
        page.wait_for_timeout(1200)
        r = page.evaluate(READ)
        off = 1200 * math.log2(r["hz"] / freq) if r["hz"] == r["hz"] and r["hz"] else 999
        check(label, r["state"] == state and r["note"] == note and abs(off) < 1 and not errors, f"{r['verdict']} | {r['detail']} | error {off:+.2f} cents {errors}")
        browser.close()

    # 100 Hz is nearest to G2, but the guitar string to tune there is A2. One note, then silence.
    browser = p.chromium.launch(args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
                                      f"--use-file-for-fake-audio-capture={string_wav(100, 2, silence=25)}"])
    page = browser.new_page()
    page.goto(args.url)
    page.click("#mic")
    page.wait_for_function("document.body.dataset.state === 'flat'", timeout=15000)
    page.wait_for_function("detail.textContent.startsWith('Last heard')", timeout=15000)
    page.wait_for_timeout(5000)
    r = page.evaluate(READ)
    check("the answer stays after the note has faded", r["state"] == "flat" and r["note"] == "A2" and "Tune up" in r["verdict"], f"{r['verdict']} | {r['detail']}")
    check("the played string is marked on the instrument", page.locator(".instrument .s.on").get_attribute("data-i") == "1" and page.locator(".instrument .s.on .turn").text_content() == "↑")
    browser.close()

    browser = p.chromium.launch(args=["--autoplay-policy=no-user-gesture-required"])
    for name, size, scheme in [("desktop", (1280, 860), "light"), ("phone", (390, 844), "light"), ("small", (320, 640), "dark"), ("landscape", (844, 390), "dark")]:
        page = browser.new_page(viewport={"width": size[0], "height": size[1]}, color_scheme=scheme, device_scale_factor=2 if name == "phone" else 1)
        errors = errors_of(page)
        page.goto(args.url)
        page.wait_for_timeout(400)
        fits = lambda: page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        check(f"{name}: fits before start", fits())
        if shots:
            page.screenshot(path=str(shots / f"{name}-ready.png"))
        page.click("#demo")
        for cents_off, state in [(-22, "flat"), (18, "sharp"), (0, "good")]:
            page.evaluate("v => { const e = document.getElementById('peg-input'); e.value = v; e.dispatchEvent(new Event('input')) }", cents_off)
            page.wait_for_function("s => document.body.dataset.state === s", arg=state, timeout=8000)
            page.wait_for_timeout(1500)
            r = page.evaluate(READ)
            check(f"{name}: demo {state}", r["state"] == state and fits(), f"{r['note']} {r['verdict']} | {r['detail']}")
            if shots:
                page.screenshot(path=str(shots / f"{name}-{state}.png"), full_page=name != "landscape")
        check(f"{name}: string is ticked", page.locator(".one.done").count() == 1)
        if name == "desktop":
            for inst in page.eval_on_selector_all("#instrument option", "o => o.map(x => x.value)"):
                page.select_option("#instrument", inst)
                if page.locator("#settings").is_visible():
                    page.click("dialog .main")
                for tun in page.eval_on_selector_all("#tuning option", "o => o.map(x => x.value)"):
                    page.select_option("#tuning", tun) if page.locator("#tuning").is_visible() else None
                    drawn, wanted = page.locator(".instrument .s").count(), page.locator(".one").count()
                    if drawn != wanted or (inst == "chromatic" and page.locator(".key").count() != 12):
                        check(f"picture of {inst} {tun}", False, f"{drawn} strings drawn, {wanted} wanted")
                page.wait_for_function("document.querySelectorAll('.instrument .on').length === 1", timeout=8000)
                if shots:
                    page.locator(".stage").screenshot(path=str(shots / f"inst-{inst}.png"))
            check("every instrument is drawn with its strings", True)
            page.select_option("#instrument", "guitar")
            page.click("#stop")
            page.evaluate("""() => { const e = document.getElementById('peg-input'); e.value = 0; demo.click(); e.value = 30; e.dispatchEvent(new Event('input')) }""")
            page.wait_for_timeout(2500)
            check("peg moved while the demo starts is not lost", page.evaluate(READ)["state"] == "sharp")
            page.locator(".pick").nth(3).click()
            page.wait_for_function("note.textContent === 'G'", timeout=5000)
            check("locking a string moves the demo to it", True)
            page.locator(".hear").nth(0).click()
            page.wait_for_timeout(500)
            check("tuner pauses while a reference note plays", page.evaluate("document.body.dataset.state") == "idle" and page.locator(".one.playing").count() == 1)
            page.wait_for_function("document.querySelectorAll('.playing').length === 0", timeout=6000)
            page.select_option("#instrument", "ukulele")
            check("ukulele has 4 strings", page.locator(".one").count() == 4)
            page.click("#open-settings")
            page.select_option("#style", "german")
            page.fill("#custom", "B1 E2 nope")
            check("bad tuning is flagged", page.get_attribute("#custom", "aria-invalid") == "true")
            page.fill("#custom", "B1 E2 Bb2")
            check("custom tuning with H and B names", page.locator(".pick").all_inner_texts() == ["H1", "E2", "B2"], str(page.locator(".pick").all_inner_texts()))
            if shots:
                page.screenshot(path=str(shots / "settings.png"))
            page.click("dialog .main")
            page.click("#stop")
            check("stop returns to the start buttons", page.is_visible("#mic"))
            page.reload()
            check("settings survive a reload", page.input_value("#instrument") == "custom")
        check(f"{name}: no errors", not errors, str(errors))
        page.close()
    browser.close()

    browser = p.chromium.launch()  # no microphone permission
    page = browser.new_page()
    page.goto(args.url)
    page.click("#mic")
    page.wait_for_function("verdict.textContent !== 'Ready to listen'", timeout=5000)
    check("a refused microphone is explained", page.is_enabled("#mic"), page.inner_text("#verdict"))
    browser.close()

print(f"\n{len(failures)} failed" if failures else "\nall passed")
raise SystemExit(bool(failures))
