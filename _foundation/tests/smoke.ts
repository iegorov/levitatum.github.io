import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import sharp from 'sharp';
import { validatePageAndGetImagePath } from './page.ts';

const image = validatePageAndGetImagePath(await readFile('dist/index.html', 'utf8'));
const entries = await readdir('dist', { recursive: true, withFileTypes: true });
const files = entries.filter(entry => !entry.isDirectory())
    .map(entry => `${entry.parentPath}/${entry.name}`);
assert.deepEqual(files.sort(), [`dist/${image}`, 'dist/index.html']);

const output = sharp(`dist/${image}`);
assert.equal((await output.metadata()).format, 'webp');
const { data, info } = await output.raw().toBuffer({ resolveWithObject: true });
assert.deepEqual([info.width, info.height], [16, 8]);
assert.equal(data.length, 16 * 8 * info.channels);
console.log('OK: static HTML, one local WebP decoded at 16×8, no client scripts');
