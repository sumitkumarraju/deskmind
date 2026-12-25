# Deskmind film

Code-driven film (Remotion) with narration made on this machine and a score synthesized from scratch.
Separate from the app: nothing here is in the app's dependencies or bundle.

```sh
npm install                                   # Remotion, puppeteer-core
uv venv -p 3.12 .venv && VIRTUAL_ENV=.venv uv pip install kokoro-onnx soundfile scipy faster-whisper
# models/: kokoro-v1.0.onnx + voices-v1.0.bin from github.com/thewh1teagle/kokoro-onnx releases
mkdir -p capture/raw && .venv/bin/python audio/meeting.py   # the spoken test meeting
node capture/film.mjs                         # real app footage, with a live recording (dev server on :5180)
node capture/spanish.mjs                      # the Spanish recording; adds to the footage above, so run it second
python audio/voice.py ref.wav                 # narration (Chatterbox) -> audio/build/vo_*.wav; audio/vo.py makes a quick Kokoro draft
.venv/bin/python audio/vo.py es               # the Spanish speaker
.venv/bin/python audio/words.py               # checks the voice against the script, times every word
.venv/bin/python audio/plan.py                # timeline -> src/timeline.json
.venv/bin/python audio/mix.py                 # score + mouse sounds + narration
ffmpeg -i audio/build/mix_raw.wav -af loudnorm=I=-16:TP=-1.5:LRA=11 -ar 48000 public/mix.wav
node stills.mjs out/sheet.jpg 2 8 15 30 60    # a sheet of frames to review
npx remotion render src/index.ts Launch out/launch-master.mp4 --crf=12 --audio-bitrate=320k
.venv/bin/python audio/vtt.py                 # captions -> ../public/video/deskmind-launch.vtt
```

The script lives in `audio/script.json`. Marks, clicks and scene changes are tied to spoken words, so a
new voice only needs the steps after `vo.py` again. The published film uses Chatterbox (MIT) for the
narration, with a Kokoro voice as its reference; no real person's voice is copied.

Web versions: two-pass x264 (1500k) and VP9 (1200k), both `yuv420p`. Without `-vf format=yuv420p` the VP9 file
keeps the master's full-range pixel format, which Chrome refuses to decode.
