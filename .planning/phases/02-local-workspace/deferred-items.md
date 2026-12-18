# Deferred items (Phase 02)

Out-of-scope findings logged during execution. Not fixed by the plan that found them.

## From 02-08

- **Unpinned metadata requests (plan 02-04 area, T-02-16).** On a first recording, headless Chrome showed transformers.js 4.3.2 requesting `config.json`, `tokenizer_config.json`, `preprocessor_config.json`, `generation_config.json`, `tokenizer.json` and both `.onnx` files under `huggingface.co/onnx-community/whisper-tiny.en/resolve/main/...` as well as under `.../resolve/794207fec2761281fe63a23a94b7e9f53a4efbc1/...`. HF redirects the `main` requests to `api/resolve-cache/.../794207.../`, because `main` currently points at that commit. The `main` requests are probably the size/cache probes (`ModelRegistry.is_pipeline_cached` and the `progress_total` size lookup), which ignore `revision`. Weights load from the pinned path. Follow-up: check whether `is_pipeline_cached` and the size probe take `revision`, or accept this and document it.
- **Spacing grep hit:** `src/components/Logo.tsx:3` uses `text-[15px]` (landing logo, untouched by Phase 2 plans).
