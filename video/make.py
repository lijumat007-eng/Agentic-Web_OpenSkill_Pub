"""Puts the filmed shots, the voice and the subtitles together.

    python video/make.py --shots <folder> --voice <folder of wav files> --out video/out/draft.mp4 [--draft shot,shot] [--silent]

--draft marks these shots as filmed with the test AI. --silent leaves the voice out, for the narrator to
record their own. Also writes the subtitles beside the video, as .srt.
"""
import argparse, json, os, tempfile, wave
from bisect import bisect_right
from concurrent.futures import ProcessPoolExecutor
from functools import lru_cache

import av, cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

W, H, BAR, STRIP, FPS = 1920, 1080, 48, 104, 30
PAGE_H = H - STRIP - BAR
INK, PAPER, RED = (27, 31, 29), (255, 255, 255), (178, 34, 34)
here = os.path.dirname(os.path.abspath(__file__))
a = argparse.ArgumentParser()
a.add_argument("--shots", required=True); a.add_argument("--voice", required=True); a.add_argument("--out", required=True)
a.add_argument("--draft", default=""); a.add_argument("--silent", action="store_true"); a.add_argument("--only", default="")
a.add_argument("--script", default="narration.json"); a.add_argument("--pause", type=float, default=0.8)  # both as in record.mjs
o = a.parse_args(); PAUSE = o.pause  # seconds between two shots
font = lambda size, bold=False: ImageFont.truetype(f"C:/Windows/Fonts/segoeui{'b' if bold else ''}.ttf", size)
ease = lambda p: (lambda q: q * q * (3 - 2 * q))(min(max(p, 0), 1))


def at(events, kind, t, start, keys):
    """The eased value of the mouse or the zoom at one moment."""
    value = start
    for e in events:
        if e["type"] not in kind or e["t"] > t: continue
        p = ease((t - e["t"]) / 1000 / e["s"]) if e.get("s") else 1
        value = [v + (e[k] - v) * p for v, k in zip(value, keys)]
    return value


def fit(box, size):
    """A zoom window with the picture's own shape, inside the page."""
    x, y, w, h = box; ratio = W / PAGE_H
    w = min(max(w, h * ratio, size["width"] / 2.1), size["width"]); h = w / ratio; k = size["height"]
    if h > k: h = k; w = h * ratio
    cx, cy = box[0] + box[2] / 2, box[1] + box[3] / 2
    return [min(max(cx - w / 2, 0), size["width"] - w), min(max(cy - h / 2, 0), k - h), w, h]


def parts(text):
    """One line's subtitles: sentences, joined while they fit on two rows."""
    out = []
    for s in text.replace("? ", "?|").replace(". ", ".|").split("|"):
        if out and len(out[-1]) + len(s) < 95: out[-1] += " " + s
        else: out.append(s)
    return out


@lru_cache(None)
def strip(text):
    im = Image.new("RGB", (W, STRIP), INK); d = ImageDraw.Draw(im); f = font(36, True); rows = [""]
    for word in text.split():
        if d.textlength(f"{rows[-1]} {word}", f) > W - 240: rows.append(word)
        else: rows[-1] = f"{rows[-1]} {word}".strip()
    for i, row in enumerate(rows): d.text((W / 2, STRIP / 2 + (i - (len(rows) - 1) / 2) * 46), row, PAPER, f, "mm")
    return np.array(im)


@lru_cache(None)
def bar(url):
    """The address of the page, as the page itself gave it. Empty for the drawn cards."""
    im = Image.new("RGB", (W, BAR), (247, 247, 244) if not url else (222, 225, 219)); d = ImageDraw.Draw(im)
    if url: d.rounded_rectangle((300, 7, W - 300, BAR - 7), 17, PAPER); d.text((W / 2, BAR / 2 - 1), url.split("://")[-1].rstrip("/"), INK, font(23), "mm")
    return np.array(im)


@lru_cache(None)
def label():
    im = Image.new("RGB", (560, 50), RED); ImageDraw.Draw(im).text((280, 25), "DRAFT: scripted test AI, not real answers", PAPER, font(25, True), "mm")
    return np.array(im)


POINTER = [(0, 0), (0, 34), (8, 27), (14, 40), (20, 37), (14, 25), (25, 25)]
def pointer(img, x, y, since):
    if not (0 <= x < W and 0 <= y < PAGE_H): return
    if since is not None and since < 0.45:
        p = since / 0.45; layer = img.copy(); cv2.circle(layer, (int(x), int(y)), int(14 + 34 * p), RED, 5, cv2.LINE_AA)
        cv2.addWeighted(layer, 1 - p, img, p, 0, img)
    pts = np.array([(x + px, y + py) for px, py in POINTER], np.int32)
    cv2.fillPoly(img, [pts], INK, cv2.LINE_AA); cv2.polylines(img, [pts], True, PAPER, 2, cv2.LINE_AA)


def pauses(voice, r):
    """Where the speaker starts again after a short silence, in seconds."""
    k = r // 50; loud = np.sqrt((voice[:len(voice) // k * k].reshape(-1, k) ** 2).mean(1)) > 0.004
    starts = [i for i in range(8, len(loud)) if loud[i] and not loud[i - 8:i].any()]
    return np.array(starts) / 50


def plan(line):
    """A shot's data, its voice, and how many pictures it needs."""
    shot = json.load(open(os.path.join(o.shots, line["shot"], "shot.json"), encoding="utf-8"))
    with wave.open(os.path.join(o.voice, f"{line['shot']}.wav")) as w:
        r = w.getframerate(); voice = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
        if w.getnchannels() == 2: voice = voice.reshape(-1, 2).mean(1)
    spoken = len(voice) / r; said = parts(line["say"])
    share = np.cumsum([0] + [len(s) for s in said]) / sum(map(len, said)) * spoken; rests = pauses(voice, r)
    for i in range(1, len(said)):  # a subtitle changes where the sentence does
        if len(rests) and abs(rests - share[i]).min() < 1: share[i] = rests[abs(rests - share[i]).argmin()]
    return shot, voice, r, spoken, round((spoken + PAUSE + line.get("hold", 0)) * FPS), said, share


def new_video(box):
    video = box.add_stream("libx264", rate=FPS); video.width, video.height, video.pix_fmt = W, H, "yuv420p"
    video.options = {"crf": "18", "preset": "veryfast"}; video.codec_context.thread_count = 2
    return video


def render(line, path):
    """One shot, without sound."""
    cv2.setNumThreads(1)
    folder = os.path.join(o.shots, line["shot"]); shot, _, _, spoken, count, said, share = plan(line)
    size, events, times, loaded = shot["size"], shot["events"], [f["t"] for f in shot["frames"]], None
    zooms = [{**e, **dict(zip("xywh", fit([e["x"], e["y"], e["w"], e["h"]], size)))} for e in events if e["type"] == "zoom"]
    speed = shot["length"] / (count / FPS)  # the pictures follow the voice, whoever speaks
    box = av.open(path, "w"); video = new_video(box)
    for k in range(count):
        t = k / FPS * 1000 * speed; i = max(bisect_right(times, t) - 1, 0)
        if loaded != i: page = cv2.cvtColor(cv2.imread(os.path.join(folder, shot["frames"][i]["file"])), cv2.COLOR_BGR2RGB); loaded = i; scale = page.shape[1] / size["width"]
        x, y, w, h = at(zooms, ("zoom",), t, [0, 0, size["width"], size["height"]], "xywh")
        img = cv2.warpAffine(page, np.float32([[W / w / scale, 0, -x * W / w], [0, W / w / scale, -y * W / w]]), (W, PAGE_H), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        mx, my = at(events, ("move",), t, [events[0]["x"], events[0]["y"]], "xy")
        clicks = [t - e["t"] for e in events if e["type"] == "click" and e["t"] <= t]
        pointer(img, (mx - x) * W / w, (my - y) * W / w, clicks[-1] / 1000 if clicks else None)
        if line["shot"] in o.draft.split(","): img[PAGE_H - 50:PAGE_H, W - 560:W] = label()
        url = [e["url"] for e in events if e["type"] == "url" and e["t"] <= t + 1][-1:] or [""]; url = url[0]
        text = said[min(max(bisect_right(list(share), k / FPS) - 1, 0), len(said) - 1)]
        frame = av.VideoFrame.from_ndarray(np.vstack([bar(url), img, strip(text)]), "rgb24"); frame.pts = k; box.mux(video.encode(frame))
    box.mux(video.encode()); box.close()
    return count, speed


stamp = lambda s: f"{int(s // 3600):02}:{int(s % 3600 // 60):02}:{int(s % 60):02},{int(s * 1000 % 1000):03}"


def main():
    os.makedirs(os.path.dirname(os.path.abspath(o.out)), exist_ok=True)
    lines = [l for l in json.load(open(os.path.join(here, o.script), encoding="utf-8")) if not o.only or l["shot"] in o.only.split(",")]
    rate, track, srt, total = 48000, [], [], 0
    with tempfile.TemporaryDirectory() as tmp:
        paths = [os.path.join(tmp, f"{l['shot']}.mp4") for l in lines]
        with ProcessPoolExecutor(4) as pool: counts, speeds = zip(*pool.map(render, lines, paths))
        box = av.open(o.out, "w", options={"movflags": "faststart"}); video = sound = None
        for line, path, count in zip(lines, paths, counts):
            _, voice, r, spoken, _, said, share = plan(line)
            with av.open(path) as part:
                if not video:
                    video = box.add_stream_from_template(part.streams.video[0]); sound = None if o.silent else box.add_stream("aac", rate=rate, layout="mono")
                move = round(total / part.streams.video[0].time_base)
                for packet in part.demux(video=0):
                    if packet.dts is None: continue
                    packet.pts += move; packet.dts += move; packet.stream = video; box.mux(packet)
            srt += [(total + share[i], total + (share[i + 1] if i + 1 < len(said) else count / FPS), s) for i, s in enumerate(said)]
            m = round(count / FPS * rate); v = np.interp(np.arange(round(spoken * rate)) / rate, np.arange(len(voice)) / r, voice)
            track.append(np.pad(v, (0, max(m - len(v), 0)))[:m]); total += count / FPS
        if sound:
            audio = np.concatenate(track).astype(np.float32); audio *= 0.85 / abs(audio).max()
            for i in range(0, len(audio), 1024):
                frame = av.AudioFrame.from_ndarray(audio[None, i:i + 1024], "fltp", "mono"); frame.sample_rate = rate; frame.pts = i; box.mux(sound.encode(frame))
            box.mux(sound.encode())
        box.close()
    with open(os.path.splitext(o.out)[0] + ".srt", "w", encoding="utf-8") as f: f.write("\n".join(f"{i + 1}\n{stamp(b)} --> {stamp(e)}\n{s}\n" for i, (b, e, s) in enumerate(srt)))
    print(f"{o.out}: {int(total // 60)}:{total % 60:04.1f}, {os.path.getsize(o.out) / 1e6:.1f} MB")
    print("speed of the pictures:", ", ".join(f"{l['shot']} {s:.2f}" for l, s in zip(lines, speeds)))


if __name__ == "__main__": main()
