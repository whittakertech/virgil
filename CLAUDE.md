# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

`@whittakertech/virgil` is a **TypeScript CLI/library** (not a Ruby engine, despite living in `~/apps/` alongside the WhittakerTech Ruby gems). It generates static-site build artifacts — OG images, `sitemap.xml`, `robots.txt` — deterministically, regenerating only what changed via content-addressed hashing. It is CI-first: designed to run in GitHub Actions during a build, not as a local dev server.

Node ≥18 (pinned to 20.11.1 in `.tool-versions`), ES modules (`"type": "module"`). All local imports use explicit `.js` extensions even for `.ts` sources — this is required for NodeNext ESM resolution; keep it when adding files.

## Commands

```bash
npm run build      # tsc → dist/, then copy:assets (cp -R src/templates dist)
npm run dev        # tsc --watch
npm test           # node --test dist/**/*.test.js  (see caveat below)
npx virgil build   # run the CLI (build the artifacts described in virgil.spec.json)
```

CLI flags: `-r/--root <dir>` (default cwd), `-o/--output <dir>` (default `public`), `-v/--verbose`.

**Test caveat:** `npm test` runs compiled `dist/**/*.test.js`, but there are currently **no test files** in `src/`. Adding a test means creating `src/**/*.test.ts` (co-located), then `npm run build` before `npm test` — the test runner only sees compiled output, so tests won't run without a build first.

**Assets caveat:** `tsc` does not copy the HTML template. The `copy:assets` step (part of `build`) copies `src/templates/` → `dist/templates/`. The OG generator resolves its default template relative to the compiled file (`dist/templates/og-default.html`), so a bare `tsc` without `copy:assets` produces a broken build.

## Architecture

The whole tool is a single orchestration function, `run()` in `src/engine/run.ts` — read this file first. Everything else is a helper it calls. The pipeline, per the three JSON files at the project root:

- **`virgil.spec.json`** — declarative input (committed). Brand/product config + an `outputs[]` array.
- **`virgil.lock.json`** — truth from the last run (gitignored). Maps each output `id` → its input hash.
- **`virgil.manifest.json`** — stable ID → cache-busted output path (gitignored). This is what a static-site generator reads to resolve references like `og:getting-started`.

Flow for each output in the spec:
1. `computeHash()` (`src/engine/hash.ts`) — SHA-256 over `stableStringify(data) + optional template contents + generatorName + GENERATOR_VERSION`. Stable stringify sorts object keys so key ordering never causes spurious regeneration. `GENERATOR_VERSION` is a manual constant — **bump it when a generator's output changes** so cached artifacts invalidate.
2. `needsRegeneration()` (`src/engine/lock.ts`) — skip if the lock's stored hash matches.
3. Dispatch on `output.type` to a generator in `src/generators/`, write the artifact.
4. `updateManifestEntry()` / `updateLockEntry()` — record the new path and hash.
5. After all outputs: `saveLock()` / `saveManifest()` write atomically (temp file + rename).

Errors are collected per-output into `result.errors` (one bad output doesn't abort the run); the CLI exits non-zero if any exist.

### Adding a new output type

This is the most common structural change and touches several files in lockstep:
1. Add the output interface to the `OutputConfig` union in `src/types/spec.ts`.
2. Create `src/generators/<type>.ts` exporting a generator that takes a context + output path and writes the file (use `ensureParentDir()` from `src/utils/fs.ts`).
3. Add a `case` to the `switch (output.type)` in `src/engine/run.ts`, wiring the generator and the manifest entry.
4. Extend the manifest type/`updateManifestEntry` type union in `src/types/manifest.ts` and `src/engine/manifest.ts` if it needs a new manifest bucket.
5. Bump `GENERATOR_VERSION` in `src/engine/hash.ts` if you also change existing output.

### OG image rendering

`src/generators/og-image.ts` renders `src/templates/og-default.html` with **Playwright headless Chromium** (1200×630 screenshot). The template engine is intentionally minimal — string replacement only:
- `{{ if path.to.value }} ... {{ endif }}` presence guards (rendered only when the dotted path resolves to non-null/undefined) — used to make brand/product logos optional.
- `{{brand.name}}`, `{{page.title}}`, etc. flat placeholder substitution.

No loops, no expressions. Playwright is a real dependency, so `virgil build` needs browsers installed (`npx playwright install chromium`) in CI. Filenames are cache-busted with a unix-second timestamp (`<id>.<timestamp>.png`), which is why the manifest indirection exists.

## Deployment / namespace note

This is a published npm package (`@whittakertech/virgil`), consumed by other WhittakerTech static sites (e.g. MosaicJS docs). It has no server deployment, no database, and no Hatchery/production namespace distinction — the global CLAUDE.md's Docker/Rails/service conventions do not apply here.
