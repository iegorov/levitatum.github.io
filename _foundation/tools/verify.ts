import { deepStrictEqual } from 'node:assert';
import { realpathSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { baseline } from '../src/lib/baseline.ts';
import { digest, inspectAsset } from '../src/lib/assets.ts';
import { check } from '../src/lib/graph.ts';
import { audit } from './journal.ts';
import { json, placements, read, workspace } from './corpus.ts';

const root = workspace(process.argv[2]);
const dist = join(root, 'proof-dist');
check(realpathSync(dist) === dist, 'dist', 'symlink');
const html = read(join(root, 'published.html'));
check(digest(html) === '3f502db98fde31db021c26ff260a851da8e31098e1333e5d582ab6c5c6ce5cea', 'source', 'revision');
const routes = baseline.map((s, i) => ({ ...s, href: '/ru/stories/' +
    ([1, 12, 28, 33, 50, 56, 57, 58].includes(i + 1) ? s.legacyAnchor + '/' : 'archive/#' + s.legacyAnchor) }));
const pages = new Map<string, string>();
for (const url of ['/', ...routes.map(r => r.href.split('#')[0])]) {
    pages.set(url, read(join(dist, url, 'index.html')));
}
const paths = [...pages.keys()].map(url => url.slice(1) + 'index.html').concat(placements.map(m => m.path));
const files = readdirSync(dist, { recursive: true, withFileTypes: true }).filter(f => !f.isDirectory());
deepStrictEqual(files.map(f => {
    check(f.isFile(), 'dist', 'unexpected symlink');
    return join(f.parentPath, f.name).slice(dist.length + 1);
}).sort(), paths.sort());
for (const m of placements) {
    const bytes = readFileSync(join(dist, m.path));
    check(bytes.length === m.bytes && digest(bytes) === m.sha256, m.id, 'rendered bytes mismatch');
}
const measured = await Promise.all(placements.map(async m => {
    const { metadata } = await inspectAsset(dist, m);
    return { ...m, width: metadata.width, height: metadata.height };
}));
const report = audit(html, pages, routes, measured);
writeFileSync(join(root, 'journal.json'), json(report), { mode: 0o600, flag: 'wx' });
console.log('Verified', report.length, 'stories and', placements.length, 'placements in', pages.size, 'pages');
