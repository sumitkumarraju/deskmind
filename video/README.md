# Deskmind launch film

Code-driven film (Remotion) with on-device narration (Kokoro) and a procedurally synthesized score.
Separate from the app: nothing here is in the app's dependencies or bundle.

```sh
npm install                                   # Remotion, puppeteer-core
uv venv -p 3.12 .venv && VIRTUAL_ENV=.venv uv pip install kokoro-onnx soundfile scipy
# models/: kokoro-v1.0.onnx + voices-v1.0.bin from github.com/thewh1teagle/kokoro-onnx releases
node capture/shots.mjs && mkdir -p public/shots && cp capture/raw/*.png public/shots/   # app footage (:5180, dark, 2x)
.venv/bin/python audio/vo.py                  # narration phrases -> audio/build/
.venv/bin/python audio/plan.py                # timeline -> src/timeline.json
.venv/bin/python audio/mix.py                 # score + SFX + VO -> audio/build/mix_raw.wav
ffmpeg -i audio/build/mix_raw.wav -af loudnorm=I=-16:TP=-1.5:LRA=11 -ar 48000 public/mix.wav
npx remotion render src/index.ts Launch out/launch-master.mp4 --crf=12 --audio-bitrate=320k
python3 audio/vtt.py                          # captions -> ../public/video/deskmind-launch.vtt
```

Web encodes (`../public/video/`): two-pass x264 at 1550k + AAC 128k with faststart, two-pass VP9 1300k + Opus 112k,
poster at 51.6 s. The script lives in `audio/script.json`; timings flow from there to the film, the mix and the captions.
