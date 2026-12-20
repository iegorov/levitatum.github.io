import { createRequire } from 'node:module';
import { readFileSync, mkdirSync, mkdtempSync, renameSync, writeFileSync, copyFileSync, readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { deepStrictEqual } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { digest } from '../src/lib/assets.ts';
import { check } from '../src/lib/graph.ts';
import { json, loadCorpus, originals, placements, read, workspace } from './corpus.ts';
import { markdown } from './model.ts';
import { source } from './source.ts';

process.umask(0o077);
const root = workspace(process.argv[2]);
const name = process.argv[3];
check(/^[a-z][a-z0-9-]+$/.test(name ?? ''), 'output', 'expected new directory name');
const output = join(root, name);
mkdirSync(output);
const stage = mkdtempSync(join(root, '.incomplete-'));
const site = join(root, 'site');
const revision = 'e17829a4cea18a2e424367a4d539f6d09b2fcc39';
execFileSync('python3', ['../docs/baseline/verify.py', site]);
const html = read(join(root, 'published.html'));
check(html === read(join(site, 'index.html')), 'published', 'revision mismatch');
const legacy = join(root, 'legacy');
for (const name of ['package.json', 'package-lock.json']) {
    deepStrictEqual(readFileSync(join(legacy, name)), readFileSync(join(site, name)));
}
const requireLegacy = createRequire(join(legacy, 'package.json'));
const pugCompiler = requireLegacy('pug') as { renderFile(path: string, options: { pretty: true }): string };
const compiled = pugCompiler.renderFile(join(site, 'templates/index.pug'), { pretty: true });
check(compiled === read(join(root, 'compiled.html')), 'compiled', 'Pug snapshot mismatch');
const entries = source(html, placements);
const pug = source(compiled, placements);
const includes = [...read(join(site, 'templates/index.pug')).matchAll(/include blocks\/stories\/(\S+)/g)];
deepStrictEqual(includes.map(m => m[1]), entries.map(s => s.legacyAnchor));
for (const [i, entry] of entries.entries()) {
    check(read(join(site, entry.template)).startsWith('article(id="' + entry.legacyAnchor + '")'), entry.id, 'template');
    if (json(entry) !== json(pug[i])) {
        writeFileSync(join(stage, 'conflict.json'), json({ html: entry, pug: pug[i] }));
        throw Error(entry.id + ': HTML/Pug conflict, owner decision required');
    }
}
const media = await originals(site, entries);
const write = (file: string, data: string) => writeFileSync(join(stage, file), data, { flag: 'wx' });
const inputs = ['published.html', 'compiled.html', 'docs/baseline/anchors.csv', 'docs/baseline/media.csv',
    'site/index.html', 'site/package-lock.json', '_foundation/package-lock.json',
    ...readdirSync(join(site, 'templates'), { recursive: true, encoding: 'utf8' })
        .filter(path => path.endsWith('.pug')).sort().map(path => 'site/templates/' + path),
    ...media.map(m => 'site/' + m.path)];
write('inputs.json', json({ revision, files: inputs.map(path => {
    const bytes = readFileSync(join(root, path));
    return { path, bytes: bytes.length, sha256: digest(bytes) };
}) }));
write('media.json', json(media));
write('missing.json', json({
    release: false, stories: entries.map(e => ({ id: e.id, missing: ['description', 'publication approval'] })),
    media: media.map(m => {
        const use = entries.find(e => e.id === m.storyId)!.blocks[m.block - 1];
        return { id: m.id, missing: ['caption', 'rights approval', 'media approval',
            ...('alt' in use && use.alt ? [] : ['alt']), ...(m.kind === 'video' ? ['posterId', 'text alternative'] : [])] };
    }),
}));
for (const { blocks, ...entry } of entries) {
    write(entry.id + '.json', json(entry));
    write(entry.id + '.md', markdown(blocks));
}
mkdirSync(join(stage, 'public/assets/img'), { recursive: true });
for (const m of media) copyFileSync(join(site, m.path), join(stage, 'public', m.path));
deepStrictEqual((await loadCorpus(stage)).entries, entries);
check(realpathSync(output) === output && !readdirSync(output).length, 'output', 'expected empty directory');
renameSync(stage, output);
console.log('Verified', entries.length, 'stories and', media.length, 'placements');
