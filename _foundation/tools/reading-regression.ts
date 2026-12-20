import { book } from '../reading/data.ts';
import { verifyGallery } from './gallery.ts';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { writeFileSync, readFileSync } from 'node:fs';
import { read, workspace, json } from './corpus.ts';
import { digest } from '../src/lib/assets.ts';
import { checkRun, view } from './check-media.ts';
import { editorial } from '../reading/data.ts';
import { audit } from './journal.ts';
import { normalize } from './normalize.ts';
import { checkPages, urls as original, routes, pathOf, proofBody } from './reading-check.ts';

const root = workspace(process.env.LEV_PRIVATE!);
const output = process.env.LEV_OUTPUT!;
assert(/^reading-[a-z0-9]+$/.test(output));
const dist = join(root, output);
assert.equal(JSON.parse(read(join(root, 'run-a/manifest.json'))).mode, 'approved');
const { collection } = await book();
const urls = [...original, ...(collection?.urls ?? [])];
const photos = collection ? await verifyGallery(root, dist) : [];
const { rows, entries } = await checkRun(root, 'run-a', dist, [
    ...urls.map(pathOf),
    ...photos.flatMap((p) => p.files.map((f) => f.path)),
    'Neucha-Regular.ttf',
    'Neucha-OFL.txt', '404.html',
    ...(collection ? ['sitemap.xml', 'robots.txt'] : []),
]);
assert.equal(
    digest(readFileSync(join(dist, 'Neucha-Regular.ttf'))),
    '320cbccd2e469eb190975cfbf3b285f460151b7f89707a947a74a1d46e7c5c39',
);
const pages = new Map<string, string>();
const copy = editorial.parse(JSON.parse(read(join(root, 'editorial.json'))));
assert(rows.some((r) => r.id === copy.cover && r.role === 'illustration'));
const prepared = new Map(rows.map((row) => [row.id, view(row)]));
const checked = checkPages(new Map(urls.map((url) => [url, read(join(dist, pathOf(url)))])), {
    copy,
    prepared,
    collection,
});
for (const [url, nodes] of checked) {
    const views = rows.filter((m) => routes.find((r) => r.id === m.storyId)!.href.split('#')[0] === url).map(view);
    pages.set(url, normalize(proofBody(url, nodes), read(join(root, 'proof-dist', pathOf(url))), views));
}
const source = read(join(root, 'published.html'));
assert.equal(digest(source), '3f502db98fde31db021c26ff260a851da8e31098e1333e5d582ab6c5c6ce5cea');
const report = audit(source, pages, routes, rows);
assert.deepEqual(report, JSON.parse(read(join(root, 'journal.json'))));
const totals = [
    report.length,
    entries.reduce((sum, e) => sum + e.blocks.length, 0),
    rows.length,
    rows.filter((r) => 'poster' in r).length,
];
assert.deepEqual(totals, [58, 628, 129, 2]);
writeFileSync(join(root, output + '-journal.json'), json(report), { flag: 'wx' });
console.log('Verified stories, blocks, placements, posters', totals);
