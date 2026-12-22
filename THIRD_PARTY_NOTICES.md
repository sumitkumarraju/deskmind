# Third-party notices

Deskmind is released under the MIT licence. It uses or credits the following third-party work.

Task extraction uses Deskmind's own engine and trained model. Whisper is a third-party open-weight model used only to turn recorded audio into text, inside the browser.

## transformers.js

- Package: `@huggingface/transformers` 4.3.2 (exact pin)
- Author: Hugging Face
- Licence: Apache-2.0 (https://github.com/huggingface/transformers.js/blob/main/LICENSE)
- Use: runs the Whisper speech-to-text pipeline inside a dedicated Web Worker (`src/speech/whisper.worker.ts`). It is the only module that imports this package.

## ONNX Runtime Web

- Package: `onnxruntime-web` (transitive dependency of transformers.js, not a direct dependency)
- Author: Microsoft
- Licence: MIT (https://github.com/microsoft/onnxruntime/blob/main/LICENSE)
- Use: WebAssembly inference backend. The wasm and its loader are bundled and served from Deskmind's own origin, so no runtime request goes to a third-party CDN for them.

## Whisper weights: tiny.en, tiny and small

- Models and pinned revisions:
  - `onnx-community/whisper-tiny.en` at `794207fec2761281fe63a23a94b7e9f53a4efbc1` (English speech, about 44 MB)
  - `onnx-community/whisper-tiny` at `ff4177021cc41f7db950912b73ea4fdf7d01d8e7` (language detection, about 44 MB)
  - `onnx-community/whisper-small` at `36050c46d777d46dc4b5f43f6d90574fc38f8732` (other languages and English translation, about 252 MB, loaded by the browser only when non-English speech is heard)
- Licence: Apache-2.0 ONNX exports of OpenAI Whisper (`openai/whisper-*`, Apache-2.0; original Whisper code and weights MIT, https://github.com/openai/whisper/blob/main/LICENSE)
- Source: https://huggingface.co/onnx-community/whisper-tiny.en, https://huggingface.co/onnx-community/whisper-tiny and https://huggingface.co/onnx-community/whisper-small, at the revisions above
- Redistribution: Deskmind serves an unmodified copy of seven files from each revision (the configs, tokenizer and the q8 encoder and decoder) from its own origin under `/models/onnx-community/<model>/`, under the Apache-2.0 licence (https://www.apache.org/licenses/LICENSE-2.0). The files are not committed to this repository: `scripts/fetch-whisper.mjs` downloads them at build time from the pinned revisions and fails the build unless each one matches the sha256 and size in `scripts/whisper-manifest.json`.
- Use: speech-to-text, language detection and speech-to-English translation only. The browser downloads the weights once from Deskmind's own site and caches them. Audio is processed in the browser and is never uploaded or stored.

## Aceternity UI

- Source: https://ui.aceternity.com (free components)
- Licence terms: https://ui.aceternity.com/licence
- Use: most patterns (TypeText, Spotlight and others) were used as inspiration and re-authored in `src/components/ui/`. Credit to Aceternity UI for the original designs.
- MacBook Scroll component (https://ui.aceternity.com/components/macbook-scroll), included as `src/components/ui/macbook-scroll.tsx` at the project owner's request. Changes: `cn` import path, optional `children` on the lid screen (renders our three-step story instead of an image), Deskmind mark instead of the Aceternity logo on the lid, unused `useMemo` import removed so TypeScript builds.
- Background Cubes Grid component (https://ui.aceternity.com/components/background-cubes-grid), included as `src/components/ui/background-cubes-grid.tsx`. Only the `cn` import path changed. Used as the landing intro backdrop, loaded lazily.
- Cloud Shader (https://ui.aceternity.com/components/cloud-shader), included as `src/components/ui/cloud-shader.tsx`. Only the `cn` import path changed. Full-screen sky behind the /login form, in its own lazy chunk.
- Text Generate Effect (https://ui.aceternity.com/components/text-generate-effect), included as `src/components/ui/text-generate-effect.tsx`. Only the `cn` import path changed. Landing intro subtitle.
- Typewriter Effect (https://ui.aceternity.com/components/typewriter-effect), included as `src/components/ui/typewriter-effect.tsx`. Only the `cn` import path changed. The smooth variant is the /login heading.
- Signup Form (https://ui.aceternity.com/components/signup-form) with its Input and Label, included as `src/components/ui/input.tsx` and `src/components/ui/label.tsx` (only the `cn` import path changed). The form itself is adapted in `src/login/Login.tsx`: Deskmind copy, the third-party password field and one social button removed, GitHub and Google disabled until accounts exist, a remember-me checkbox added.

## 21st.dev

- Smoke Wind Footer by Kedhareswer (https://21st.dev), included as `src/components/ui/smoke-wind-footer.tsx` at the project owner's request. Changes: the word, links, actions and legal row are props, the newsletter form is removed, the lettering uses Geist. The smoke solver is unchanged. Landing footer, loaded lazily.
- Live Waveform from ElevenLabs UI (https://21st.dev/@ElevenLabs-crawled/components/live-waveform, https://ui.elevenlabs.io), adapted as `src/components/ui/live-waveform.tsx`: reads the level of our own recorder instead of opening a second microphone stream. Recording dialog.
- Command Palette by vovalopuh13 (https://21st.dev/@vovalopuh13/components/command-palette): the preview pane and lit active row in `src/app/CommandPalette.tsx` are adapted from it. Search, keyboard handling and data are our own.
- Liquid Glass Button (source supplied by the project owner, 21st.dev format; author not stated in it): the bevelled rim of `.liquid` in `src/index.css` is adapted from it. No component code is included.

## three.js

- Source: https://github.com/mrdoob/three.js
- Licence: MIT, Copyright (c) 2010-2026 three.js authors
- Use: WebGL renderer for the Background Cubes Grid on the landing intro. Loaded in its own lazy chunk, never part of /app.

## Icons and utilities

- @tabler/icons-react (MIT, https://github.com/tabler/tabler-icons): key icons on the MacBook Scroll keyboard.
- @radix-ui/react-label (MIT, https://github.com/radix-ui/primitives): accessible label primitive used by the Aceternity Label on /login.
- lucide-react (ISC, https://github.com/lucide-icons/lucide), clsx (MIT), tailwind-merge (MIT): installed for the Aceternity components; `cn` in `src/lib/utils.ts` uses clsx and tailwind-merge.

## Launch film (`public/video/deskmind-launch.*`)

Built from `video/` (its own package, not part of the app bundle). Every sound and image in it is listed here.

- **Footage**: headless Chrome captures of the Deskmind app itself (`/app?demo=1` demo workspace, dark theme, 2x). Our own work.
- **Narration**: synthesized on this machine with Kokoro-82M v1.0 (https://huggingface.co/hexgrad/Kokoro-82M, Apache-2.0) through kokoro-onnx (https://github.com/thewh1teagle/kokoro-onnx, MIT; model files from its releases). English voice `af_heart`, Hindi voice `hf_alpha`. Hindi phonemes via espeak-ng (GPL-3.0, used as a tool through `espeakng-loader`, not distributed). No paid or cloud TTS.
- **Music and sound effects**: original, synthesized from code in `video/audio/mix.py` (numpy/scipy oscillators, filtered noise and a synthetic reverb). No samples, loops or third-party recordings. Released with the repo under MIT.
- **Rendering**: Remotion 4 (https://www.remotion.dev, Remotion License: free for individuals and small teams), with ffmpeg (LGPL/GPL, used as a tool) for the final H.264, VP9 and Opus encodes.
- **Fonts**: Geist and Geist Mono (SIL OFL 1.1, Vercel), Noto Sans Devanagari (SIL OFL 1.1, Google), loaded through `@remotion/google-fonts`.
