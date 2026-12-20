import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import sharp from 'sharp';
import { validatePageAndGetImagePath } from './page.ts';

import { expected } from './expected.ts';

const image = validatePageAndGetImagePath(await readFile('dist/index.html', 'utf8'), expected);
const archive = expected.filter(e => e.href.includes('#'));
assert.equal(archive.length, 50);
const targets = new Map([
    ['/ru/about/', 'Пример P-002'], ['/ru/contact/', 'Пример P-003'],
    ['/ru/world/', 'Пример P-004'], ['/ru/works/', 'Пример P-005'],
    ['/ru/workshop/', 'Пример P-006'], ['/ru/works/alpha/', 'Пример W-001'],
    ['/ru/works/beta/', 'Пример W-002'], ['/ru/stories/archive/', 'Сборник'],
]);
for (const { href, label } of expected) if (!href.includes('#')) targets.set(href, label);
const allowed = [`dist/${image}`, 'dist/index.html'];
for (const [url, title] of targets) {
    const path = 'dist' + url + 'index.html';
    allowed.push(path);
    validatePageAndGetImagePath(await readFile(path, 'utf8'), title === 'Сборник' ? archive : [], title, false);
}
const entries = await readdir('dist', { recursive: true, withFileTypes: true });
const files = entries.filter(entry => !entry.isDirectory())
    .map(entry => `${entry.parentPath}/${entry.name}`);
assert.deepEqual(files.sort(), allowed.sort());

const output = sharp(`dist/${image}`);
assert.equal((await output.metadata()).format, 'webp');
const { data, info } = await output.raw().toBuffer({ resolveWithObject: true });
assert.deepEqual([info.width, info.height], [16, 8]);
assert.equal(data.length, 16 * 8 * info.channels);
console.log('OK: 17 static pages, 58 targets (8 + 50), one local WebP decoded at 16×8, no client scripts');
