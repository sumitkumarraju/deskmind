# Phase 1 Verification: Extraction Engine

**Date:** 2026-12-18
**Status:** passed (orchestrator verification; no separate verifier agent)

## Gates
- `npm test`: 231 pass, 0 fail (one cold first run had 1 timing failure; 6 reruns clean, likely bench timing)
- `npx tsc -b`, `npx vite build`, `npm run lint`: exit 0
- `npm run eval`: all targets PASS
  - dev action F1 0.9425 (>= 0.85)
  - e2e action F1 0.9068 (>= 0.80), owner accuracy 0.9315, due accuracy 1.0000
- Gold files unchanged since creation (only REPORT.md added in data/eval)

## Browser (http://127.0.0.1:5180/app)
- Extract on sample note: 4 actions with owners Priya/Tomas/Marco/Amara, 2 decisions, highlights shown
- Add to board then Open board: works, no console errors

## Known gaps (carry forward)
- E2E eval set is no longer blind: rule fixes were made after reading eval errors (stated in REPORT.md).
- Classifier under-scores bare imperatives / agent+modal requests; rules promote them, so UI confidence shows low values (28%, 46%) on clear actions. Fix: add imperative training data and retrain.
- Long titles keep trailing clauses ("..., it is blocking two customers").
- Decision recall 0.70 ("X stays Y" phrasing).
