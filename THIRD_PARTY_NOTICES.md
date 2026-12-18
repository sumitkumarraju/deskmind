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

## Whisper tiny.en weights

- Model: `onnx-community/whisper-tiny.en` at revision `794207fec2761281fe63a23a94b7e9f53a4efbc1`
- Licence: Apache-2.0 ONNX export of OpenAI Whisper (original weights and code MIT, https://github.com/openai/whisper/blob/main/LICENSE)
- Use: speech-to-text only. The weights (about 41 MB, q8) are downloaded at runtime from huggingface.co on the first recording and cached by the browser. Audio is processed in the browser and is never uploaded or stored.

## Aceternity UI

- Source: https://ui.aceternity.com (free components)
- Licence terms: https://ui.aceternity.com/licence
- Use: free component patterns were used as inspiration and re-authored in `src/components/ui/`. No component was copied verbatim. Credit to Aceternity UI for the original designs.
- MacBook Scroll pattern (https://ui.aceternity.com/components/macbook-scroll), re-implemented with motion/react and Deskmind tokens in `src/landing/MacbookScroll.tsx`. No code was copied.
