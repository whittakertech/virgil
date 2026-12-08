import { readFile } from 'fs/promises';
import { reconcile } from '@whittakertech/cas';
import type { ArtifactSpec } from '@whittakertech/cas';
import { VirgilSpec } from '../types/spec.js';
import { VirgilManifest } from '../types/manifest.js';
import { PathResolver } from '../utils/paths.js';
import { hashFile } from './hash.js';
import { loadManifest, saveManifest, updateManifestEntry } from './manifest.js';
import { JsonFileStore } from './cas-store.js';
import { buildPlan, buildRecipe, OutputPlan } from './recipe.js';
import { generateOGImage, generateOGImageFilename, resolveOgTemplatePath } from '../generators/og-image.js';
import { generateSitemap } from '../generators/sitemap.js';
import { generateRobots } from '../generators/robots.js';

export interface RunOptions {
  rootDir: string;
  outputDir: string;
  verbose?: boolean;
}

export interface RunResult {
  generated: number;
  skipped: number;
  errors: string[];
}

/**
 * Main orchestration — the heart of Virgil. Change-detection is delegated to
 * CAS's {@link reconcile}: the spec becomes a Recipe, each output an artifact,
 * and CAS decides which artifacts are stale/missing/corrupt. Virgil only owns the
 * generators and its public manifest (stable id → cache-busted URL).
 */
export async function run(options: RunOptions): Promise<RunResult> {
  const paths = new PathResolver(options.rootDir);
  const result: RunResult = { generated: 0, skipped: 0, errors: [] };

  // Manifest is loaded up-front and saved in `finally` so partial progress (and
  // entries for skipped outputs) always persist.
  const manifest = await loadManifest(paths.manifest);

  try {
    const specContents = await readFile(paths.spec, 'utf-8');
    const spec: VirgilSpec = JSON.parse(specContents);

    if (options.verbose) {
      console.log(`📋 Loaded spec with ${spec.outputs.length} outputs`);
    }

    const templatePath = resolveOgTemplatePath();
    const plan = buildPlan(spec, options.outputDir);
    const recipe = buildRecipe(spec, plan, templatePath);
    const store = new JsonFileStore(paths.cas);

    // CAS calls `execute` only for artifacts that need regenerating, with `index`
    // aligned to the plan (recipe.artifacts is built in plan order). A throw here
    // is isolated by CAS to this one artifact — no manifest is recorded (so it
    // stays stale/missing and retries next run) and the rest of the pass still
    // proceeds. So we just generate and let failures propagate; CAS collects them
    // into `reconciliation.errors`, which we map back to output ids below.
    const execute = async (_artifact: ArtifactSpec, index: number): Promise<void> => {
      const item = plan[index];
      if (options.verbose) {
        console.log(`🔨 Generating ${item.output.id}`);
      }
      await generateAndRecord(spec, item, manifest);
      result.generated++;
    };

    const reconciliation = await reconcile(recipe, store, execute);

    // Per-artifact generator failures CAS isolated — report each with its id.
    const failedKeys = new Set(reconciliation.errors.map((e) => e.key));
    for (const { index, error } of reconciliation.errors) {
      const item = plan[index];
      result.errors.push(`${item?.output.id ?? `artifact ${index}`}: ${error.message}`);
    }

    // Everything CAS didn't regenerate: unchanged (skip) or orphaned (present
    // without provenance — never auto-regenerated; needs a manual clear once).
    // A failed artifact is neither generated nor skipped — it's an error.
    for (const artifact of reconciliation.artifacts) {
      if (artifact.regenerated || failedKeys.has(artifact.key)) continue;
      result.skipped++;
      if (artifact.state === 'orphaned') {
        console.warn(`⚠️  ${artifact.key} is orphaned (output exists without CAS provenance) — not regenerated. Delete it to force a rebuild.`);
      } else if (options.verbose) {
        const item = planItemForKey(plan, artifact.key);
        console.log(`⏭️  Skipping ${item?.output.id ?? artifact.key} (${artifact.state})`);
      }
    }

    if (options.verbose) {
      console.log(`✅ Generated: ${result.generated}, Skipped: ${result.skipped}, Errors: ${result.errors.length}`);
    }

    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // A generator failure was already recorded with its output id in `execute`;
    // only add a Fatal for genuinely top-level failures (bad spec, etc.).
    if (result.errors.length === 0) {
      result.errors.push(`Fatal: ${message}`);
    }
    return result;
  } finally {
    await saveManifest(paths.manifest, manifest);
  }
}

/** Generate one output to disk and record its (cache-busted) manifest entry. */
async function generateAndRecord(
  spec: VirgilSpec,
  item: OutputPlan,
  manifest: VirgilManifest,
): Promise<void> {
  const { output, outputPath } = item;

  switch (output.type) {
    case 'og-image': {
      await generateOGImage(
        { brand: spec.brand, product: spec.product, output },
        outputPath,
      );
      const filename = generateOGImageFilename(output.id);
      const version = await shortFingerprint(outputPath);
      updateManifestEntry(manifest, 'og', output.id, `/og/${filename}?v=${version}`);
      break;
    }
    case 'sitemap': {
      await generateSitemap({ output }, outputPath);
      updateManifestEntry(manifest, 'sitemap', output.id, '/sitemap.xml');
      break;
    }
    case 'robots': {
      await generateRobots({ output }, outputPath);
      updateManifestEntry(manifest, 'robots', output.id, '/robots.txt');
      break;
    }
  }
}

/** First 8 hex chars of the file's content fingerprint — the OG cache-buster. */
async function shortFingerprint(path: string): Promise<string> {
  const fp = await hashFile(path); // `sha256:<hex>`
  return fp.slice(fp.indexOf(':') + 1, fp.indexOf(':') + 9);
}

/** Reverse the CAS artifact key (recipe.id::<sorted output paths>) back to a plan item. */
function planItemForKey(plan: OutputPlan[], key: string): OutputPlan | undefined {
  const paths = key.slice(key.indexOf('::') + 2);
  return plan.find(
    (item) => item.outputPath === paths || paths.split(',').includes(item.outputPath),
  );
}
