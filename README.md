# Deskmind

Deskmind turns meeting notes, transcripts and recordings into assigned tasks with owners, due dates and priorities, and keeps decisions on record. Task extraction runs in your browser on Deskmind's own engine, so meeting content is never sent to an AI provider.

## Workspace (local)

The workspace at `/app` runs entirely in this browser and saves to local storage.

- **Notes with autosave.** Paste or type a meeting; every edit is saved automatically and the note list shows when it last changed.
- **Import.** Drop or pick `.txt`, `.md`, `.vtt` or `.srt` files up to 2 MB each. Each file becomes a note; the engine reads subtitle cues and speaker labels when it extracts tasks.
- **Recording.** Record a meeting in the browser and get a transcript note that is extracted straight away (see Speech-to-text below).
- **Review.** Extracted tasks arrive in a review step with owner, due date and priority. Any task whose model confidence is below 60% is flagged so you check it before adding it to the board.
- **Keyboard board.** Every card can be moved without a mouse: focus a card, press Space to pick it up, use the arrow keys to move it, Space to drop it, or Esc to cancel. Pointer and touch drag work too.
- **Search.** Press Cmd+K (Ctrl+K on Windows and Linux) to search notes, tasks and decisions. Search uses Deskmind's own BM25 index built in the browser; nothing is sent anywhere.
- **Decisions.** The decisions view lists every decision found across your notes, with a link back to the sentence it came from.

### Speech-to-text

Recording uses the open-weight Whisper tiny.en model (`onnx-community/whisper-tiny.en` at a pinned revision) through transformers.js, running in a Web Worker in your tab.

- The 41 MB model downloads once from huggingface.co on your first recording and is cached by your browser after that.
- Audio never leaves your device and is not saved. It is held in memory only until the transcript note exists, then released.
- Chrome's Web Speech API is not used, because it sends audio to Google's servers.
- Whisper only turns speech into text. Finding tasks, owners, dates and decisions is done by Deskmind's own extraction engine.

Licences and sources for Whisper, transformers.js and ONNX Runtime Web are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Development notes (Vite template)

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `tsrs` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.
