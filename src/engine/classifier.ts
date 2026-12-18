// Bundled classifier: weights are imported statically at build time, never fetched.
import weights from './weights/classifier.v1.json' with { type: 'json' };
import { createClassifier, type Classifier, type WeightsFile } from './model.ts';

let instance: Classifier | null = null;

export function getClassifier(): Classifier {
  if (!instance) instance = createClassifier(weights as WeightsFile);
  return instance;
}
