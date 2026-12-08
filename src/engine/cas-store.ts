import { readFile, writeFile, rename } from 'fs/promises';
import type { ArtifactManifest, CasStore } from '@whittakertech/cas';

interface StoreFile {
  version: '0.1';
  manifests: Record<string, ArtifactManifest>;
  blobs: Record<string, string>; // base64
}

const STORE_VERSION = '0.1' as const;

/**
 * A filesystem-backed {@link CasStore}: persists CAS provenance to a single JSON
 * file so incremental regeneration survives across separate `virgil build`
 * invocations (the role Virgil's old `virgil.lock.json` played). CAS anticipates
 * a filesystem backend but doesn't ship one — Virgil provides it, which keeps
 * Virgil on Node 20 (CAS's own `SqliteStore` needs `node:sqlite` / Node >= 22.5).
 *
 * Loaded lazily on first access and written atomically (temp file + rename) on
 * every mutation, mirroring the atomic writes the lock/manifest already use.
 */
export class JsonFileStore implements CasStore {
  #loaded = false;
  #data: StoreFile = { version: STORE_VERSION, manifests: {}, blobs: {} };

  constructor(private readonly path: string) {}

  private async load(): Promise<void> {
    if (this.#loaded) return;
    try {
      const contents = await readFile(this.path, 'utf-8');
      const parsed = JSON.parse(contents) as Partial<StoreFile>;
      this.#data = {
        version: STORE_VERSION,
        manifests: parsed.manifests ?? {},
        blobs: parsed.blobs ?? {},
      };
    } catch {
      // Missing or unreadable store — start empty (first run).
      this.#data = { version: STORE_VERSION, manifests: {}, blobs: {} };
    }
    this.#loaded = true;
  }

  private async persist(): Promise<void> {
    const contents = JSON.stringify(this.#data, null, 2);
    const tempPath = `${this.path}.tmp`;
    await writeFile(tempPath, contents, 'utf-8');
    await rename(tempPath, this.path);
  }

  async getManifest(key: string): Promise<ArtifactManifest | undefined> {
    await this.load();
    return this.#data.manifests[key];
  }

  async putManifest(key: string, manifest: ArtifactManifest): Promise<void> {
    await this.load();
    this.#data.manifests[key] = manifest;
    await this.persist();
  }

  async allManifests(): Promise<Map<string, ArtifactManifest>> {
    await this.load();
    return new Map(Object.entries(this.#data.manifests));
  }

  async getBlob(key: string): Promise<Uint8Array | undefined> {
    await this.load();
    const b64 = this.#data.blobs[key];
    return b64 === undefined ? undefined : new Uint8Array(Buffer.from(b64, 'base64'));
  }

  async putBlob(key: string, data: Uint8Array): Promise<void> {
    await this.load();
    this.#data.blobs[key] = Buffer.from(data).toString('base64');
    await this.persist();
  }
}
