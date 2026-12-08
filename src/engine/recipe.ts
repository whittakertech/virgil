import { join } from 'path';
import { stableStringify } from '@whittakertech/cas';
import type { Recipe, ArtifactSpec, InputInstruction } from '@whittakertech/cas';
import { VirgilSpec, OutputConfig } from '../types/spec.js';
import { GENERATOR_VERSION } from './hash.js';

export const VIRGIL_GENERATOR = `virgil@${GENERATOR_VERSION}`;

export type ManifestBucket = 'og' | 'sitemap' | 'robots';

/** Everything run() needs about one spec output, aligned 1:1 with a CAS artifact. */
export interface OutputPlan {
  output: OutputConfig;
  /** Absolute on-disk path CAS inspects and the generator writes. */
  outputPath: string;
  /** Which manifest bucket this output records into. */
  bucket: ManifestBucket;
}

/**
 * Absolute output path for one spec output. OG images use a *stable* name
 * (`og/<id>.png`, overwritten in place) rather than a timestamped one so CAS's
 * file-inspection memoization works — cache-busting moves to the manifest URL.
 */
export function resolveOutputPath(outputDir: string, output: OutputConfig): string {
  switch (output.type) {
    case 'og-image':
      return join(outputDir, 'og', `${output.id}.png`);
    case 'sitemap':
      return join(outputDir, 'sitemap.xml');
    case 'robots':
      return join(outputDir, 'robots.txt');
  }
}

function bucketFor(output: OutputConfig): ManifestBucket {
  return output.type === 'og-image' ? 'og' : output.type;
}

/** The ordered per-output plan; index i corresponds to recipe.artifacts[i]. */
export function buildPlan(spec: VirgilSpec, outputDir: string): OutputPlan[] {
  return spec.outputs.map((output) => ({
    output,
    outputPath: resolveOutputPath(outputDir, output),
    bucket: bucketFor(output),
  }));
}

/**
 * Build the CAS {@link Recipe} for a Virgil run. `brand`/`product` are
 * recipe-level inputs (a change invalidates every artifact); each output's own
 * config is an artifact-level input (invalidates only itself); the OG template is
 * an artifact-level input of each OG artifact (so a template edit regenerates the
 * OG images, which the old per-output hash never noticed).
 */
export function buildRecipe(
  spec: VirgilSpec,
  plan: OutputPlan[],
  templatePath: string,
): Recipe {
  const recipeInputs: InputInstruction[] = [
    { scope: 'recipe', kind: 'literal', id: 'brand', value: stableStringify(spec.brand) },
    { scope: 'recipe', kind: 'literal', id: 'product', value: stableStringify(spec.product) },
  ];

  const artifacts: ArtifactSpec[] = plan.map(({ output, outputPath }) => {
    const inputs: InputInstruction[] = [
      { scope: 'artifact', kind: 'literal', id: `config:${output.id}`, value: stableStringify(output) },
    ];
    if (output.type === 'og-image') {
      inputs.unshift({ scope: 'artifact', kind: 'file', id: 'og-template', path: templatePath });
    }
    return {
      inputs,
      outputs: [{ kind: 'file', path: outputPath }],
    };
  });

  return {
    id: `virgil:${spec.product.name}`,
    version: GENERATOR_VERSION,
    generator: VIRGIL_GENERATOR,
    recipeInputs,
    artifacts,
  };
}
