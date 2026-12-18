# Dataset License

## Provenance

Every sentence in this directory was written by the Deskmind authors:

- `data/hand/*.jsonl`: hand-written, realistic meeting language (stand-ups, planning, reviews, sales and support calls, incidents and ops, people and hiring, written notes and speech-to-text style text, and hard negatives).
- `data/train.jsonl` and `data/dev.jsonl`: the hand-written rows above plus rows produced by our own template generator, `scripts/gen-data.ts` (fixed seed, regenerated with `npm run gen-data`).
- `data/eval/`: hand-written evaluation transcripts and gold annotations.

The dataset contains no third-party corpus text and no real people's meeting content. All names, companies, products and events are fictional; any resemblance to real people or organisations is coincidental.

The AMI Meeting Corpus (CC BY 4.0) was considered as a source of realistic disfluent negatives and was **not used**. No AMI, ICSI or other corpus text appears in any file here.

## The `source` field

Every row carries a `source` (and a `group`, which is the train/dev split unit):

| Prefix | Meaning | Example |
|--------|---------|---------|
| `hand:` | Hand-written by the Deskmind authors. Format `hand:<file>:<scenario>`, where `<file>` is the file stem in `data/hand/` and `<scenario>` is one small meeting scene. | `hand:standups:s03` |
| `gen:` | Produced by our template generator `scripts/gen-data.ts`. Format `gen:<templateId>`. | `gen:t07` |

Labelling rules are in `data/LABELING.md`.

## License

The dataset is released under the MIT License, the same license as the repository.

```
MIT License

Copyright (c) 2026 Deskmind authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
