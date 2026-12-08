export { run } from './engine/run.js';
export { computeHash, hashFile } from './engine/hash.js';
export { loadManifest, saveManifest } from './engine/manifest.js';
export { JsonFileStore } from './engine/cas-store.js';
export { buildRecipe, buildPlan, resolveOutputPath, VIRGIL_GENERATOR } from './engine/recipe.js';

// Superseded by CAS provenance (virgil.cas.json); kept for back-compat.
export { loadLock, saveLock } from './engine/lock.js';

export type { VirgilSpec, OutputConfig } from './types/spec.js';
export type { VirgilLock, LockEntry } from './types/lock.js';
export type { VirgilManifest } from './types/manifest.js';
export type { OutputPlan, ManifestBucket } from './engine/recipe.js';
