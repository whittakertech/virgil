import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, rm, mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { computeHash, hashFile, GENERATOR_VERSION } from './hash.js';

test('computeHash returns a sha256-prefixed hex digest', async () => {
  const hash = await computeHash({ data: { a: 1 }, generatorName: 'og-image' });
  assert.match(hash, /^sha256:[0-9a-f]{64}$/);
});

test('computeHash is deterministic for identical input', async () => {
  const input = { data: { title: 'Home', priority: 1 }, generatorName: 'sitemap' };
  const a = await computeHash(input);
  const b = await computeHash(input);
  assert.equal(a, b);
});

test('computeHash ignores object key ordering (stable stringify)', async () => {
  const a = await computeHash({ data: { a: 1, b: 2 }, generatorName: 'og-image' });
  const b = await computeHash({ data: { b: 2, a: 1 }, generatorName: 'og-image' });
  assert.equal(a, b);
});

test('computeHash normalizes keys in nested objects and arrays', async () => {
  const a = await computeHash({
    data: { page: { title: 'T', url: 'U' }, tags: [{ x: 1, y: 2 }] },
    generatorName: 'og-image'
  });
  const b = await computeHash({
    data: { tags: [{ y: 2, x: 1 }], page: { url: 'U', title: 'T' } },
    generatorName: 'og-image'
  });
  assert.equal(a, b);
});

test('computeHash changes when data changes', async () => {
  const a = await computeHash({ data: { title: 'Home' }, generatorName: 'og-image' });
  const b = await computeHash({ data: { title: 'About' }, generatorName: 'og-image' });
  assert.notEqual(a, b);
});

test('computeHash changes when generatorName changes', async () => {
  const data = { title: 'Home' };
  const a = await computeHash({ data, generatorName: 'og-image' });
  const b = await computeHash({ data, generatorName: 'sitemap' });
  assert.notEqual(a, b);
});

test('computeHash incorporates template contents when a path is given', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'virgil-hash-'));
  try {
    const templateA = join(dir, 'a.html');
    const templateB = join(dir, 'b.html');
    await writeFile(templateA, '<h1>{{page.title}}</h1>', 'utf-8');
    await writeFile(templateB, '<h2>{{page.title}}</h2>', 'utf-8');

    const data = { title: 'Home' };
    const withA = await computeHash({ data, generatorName: 'og-image', templatePath: templateA });
    const withB = await computeHash({ data, generatorName: 'og-image', templatePath: templateB });
    const without = await computeHash({ data, generatorName: 'og-image' });

    assert.notEqual(withA, withB);
    assert.notEqual(withA, without);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('hashFile hashes raw file contents', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'virgil-hash-'));
  try {
    const same1 = join(dir, 'same1.txt');
    const same2 = join(dir, 'same2.txt');
    const other = join(dir, 'other.txt');
    await writeFile(same1, 'identical bytes', 'utf-8');
    await writeFile(same2, 'identical bytes', 'utf-8');
    await writeFile(other, 'different bytes', 'utf-8');

    const h1 = await hashFile(same1);
    const h2 = await hashFile(same2);
    const h3 = await hashFile(other);

    assert.match(h1, /^sha256:[0-9a-f]{64}$/);
    assert.equal(h1, h2);
    assert.notEqual(h1, h3);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('GENERATOR_VERSION is exported as a version string', () => {
  assert.match(GENERATOR_VERSION, /^\d+\.\d+\.\d+$/);
});
