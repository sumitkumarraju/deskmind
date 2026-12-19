# Narration with Kokoro-82M (Apache-2.0) via kokoro-onnx, fully on this machine.
# Usage: .venv/bin/python audio/vo.py  -> audio/build/vo_<id>.wav + audio/build/vo.json (durations)
import json, os, sys
import soundfile as sf
from kokoro_onnx import Kokoro

LINES = json.load(open(os.path.join(os.path.dirname(__file__), 'script.json')))
os.makedirs('audio/build', exist_ok=True)
k = Kokoro('models/kokoro-v1.0.onnx', 'models/voices-v1.0.bin')
only = set(sys.argv[1:])
meta = {}
for line in LINES:
    if only and line['id'] not in only:
        continue
    samples, sr = k.create(line['text'], voice=line.get('voice', 'af_heart'), speed=line.get('speed', 0.95), lang=line.get('lang', 'en-us'))
    path = f"audio/build/vo_{line['id']}.wav"
    sf.write(path, samples, sr)
    meta[line['id']] = round(len(samples) / sr, 3)
    print(line['id'], meta[line['id']], 's')
prev = json.load(open('audio/build/vo.json')) if os.path.exists('audio/build/vo.json') else {}
prev.update(meta)
json.dump(prev, open('audio/build/vo.json', 'w'), indent=1)
