import { deepStrictEqual } from 'node:assert';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { baseline } from '../src/lib/baseline.ts';
import { digest } from '../src/lib/assets.ts';
import { check } from '../src/lib/graph.ts';
import { audit } from './journal.ts';
import { json, read, workspace } from './corpus.ts';
import { normalize } from './normalize.ts';
import { checkRun, view } from './check-media.ts';

const root = workspace(process.env.LEV_PRIVATE!);
const run = process.env.LEV_RUN!;
const dist = join(root, 'proof-' + run);
const routes = baseline.map((s, i) => ({ ...s, href: '/ru/stories/' +
    ([1, 12, 28, 33, 50, 56, 57, 58].includes(i + 1) ? s.legacyAnchor + '/' : 'archive/#' + s.legacyAnchor) }));
const urls = new Set(['/', ...routes.map(r => r.href.split('#')[0])]);
const { rows, entries } = await checkRun(root, run, dist, [...urls].map(url => url.slice(1) + 'index.html'));
const pages = new Map<string, string>();
for (const url of urls) {
    const page = (dir: string) => read(join(dir, url, 'index.html'));
    const views = rows.filter(m => routes.find(r => r.id === m.storyId)!.href.split('#')[0] === url).map(view);
    pages.set(url, normalize(page(dist), page(join(root, 'proof-dist')), views));
}
const source = read(join(root, 'published.html'));
check(digest(source) === '3f502db98fde31db021c26ff260a851da8e31098e1333e5d582ab6c5c6ce5cea', 'source', 'revision');
const report = audit(source, pages, routes, rows);
deepStrictEqual(report, JSON.parse(read(join(root, 'journal.json'))));
const blocks = entries.reduce((n, e) => n + e.blocks.length, 0);
check(blocks === 628 && report.length === 58, 'corpus', 'count');
writeFileSync(join(root, run + '-journal.json'), json(report), { flag: 'wx' });
console.log(report.length, blocks, rows.length, rows.filter(m => m.kind === 'video').length);
