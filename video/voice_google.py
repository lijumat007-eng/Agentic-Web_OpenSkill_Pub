"""Speaks the narration with Google Text-to-Speech, one wav file per shot.

    python video/voice_google.py --project <project> --list
    python video/voice_google.py --project <project> --voice en-IN-Chirp3-HD-Kore --out <folder> [--rate 1.0]

It uses the gcloud login of this computer, so there is no key to keep. Only the words in
narration.json are sent. Needs texttospeech.googleapis.com to be enabled in the project.
"""
import argparse, base64, json, os, re, shutil, subprocess, urllib.error, urllib.request, wave
from concurrent.futures import ThreadPoolExecutor

import numpy as np

a = argparse.ArgumentParser()
a.add_argument("--project", required=True); a.add_argument("--voice"); a.add_argument("--out")
a.add_argument("--rate", type=float, default=1.0); a.add_argument("--list", action="store_true"); a.add_argument("--only", default="")
a.add_argument("--script", default="narration.json", help="narration.json or demo.json"); a.add_argument("--trim", action="store_true", help="cut the silence before and after each sentence")
o = a.parse_args()
token = subprocess.run([shutil.which("gcloud"), "auth", "print-access-token"], capture_output=True, text=True, check=True).stdout.strip()


def call(path, body=None):
    request = urllib.request.Request("https://texttospeech.googleapis.com/v1/" + path, json.dumps(body).encode() if body else None,
        {"Authorization": "Bearer " + token, "x-goog-user-project": o.project, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=60) as answer: return json.load(answer)
    except urllib.error.HTTPError as e:
        raise SystemExit(f"{e.code}: {json.load(e).get('error', {}).get('message', '')[:300]}")


def trim(path, margin=0.08):
    with wave.open(path) as w: rate, d = w.getframerate(), np.frombuffer(w.readframes(w.getnframes()), np.int16)
    loud = np.flatnonzero(abs(d.astype(int)) > 400); keep = int(margin * rate)
    with wave.open(path, "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate); w.writeframes(d[max(loud[0] - keep, 0):loud[-1] + 2 * keep].tobytes())


def speak(line):
    text = re.sub(r"₹(\d+)", r"\1 rupees", line["say"])
    sound = call("text:synthesize", {"input": {"text": text}, "voice": {"languageCode": "-".join(o.voice.split("-")[:2]), "name": o.voice},
        "audioConfig": {"audioEncoding": "LINEAR16", "sampleRateHertz": 24000, "speakingRate": o.rate}})["audioContent"]
    path = os.path.join(o.out, line["shot"] + ".wav")
    with open(path, "wb") as f: f.write(base64.b64decode(sound))
    if o.trim: trim(path)
    return len(text)


if o.list:
    for v in sorted(call("voices?languageCode=en-IN")["voices"], key=lambda v: v["name"]): print(v["name"], v["ssmlGender"].lower())
else:
    os.makedirs(o.out, exist_ok=True)
    lines = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), o.script), encoding="utf-8"))
    lines = [l for l in lines if not o.only or l["shot"] in o.only.split(",")]
    with ThreadPoolExecutor(4) as pool: print(o.voice, len(lines), "sentences,", sum(pool.map(speak, lines)), "characters")
