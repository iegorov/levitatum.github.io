import { readdirSync, existsSync, lstatSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { deepStrictEqual } from 'node:assert';
import { baseline } from '../src/lib/baseline.ts';
import { check } from '../src/lib/graph.ts';
import { digest, inspectAsset } from '../src/lib/assets.ts';
import { original, readBody, record, type Entry, type Original } from './model.ts';

export const read = (path: string) => readFileSync(path, 'utf8');
export const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n';

export function workspace(input: string) {
    const root = realpathSync(input);
    const stat = statSync(root);
    check(stat.uid === process.getuid?.() && (stat.mode & 0o777) === 0o700 &&
        realpathSync('.') === join(root, '_foundation') && !process.env.CI, 'workspace', 'private copy required');
    for (let dir = process.cwd(); ; dir = dirname(dir)) {
        check(!existsSync(join(dir, '.git/HEAD')) && !lstatSync(join(dir, '.git'), { throwIfNoEntry: false })?.isFile(), 'workspace', 'inside Git');
        if (dir === dirname(dir)) break;
    }
    return root;
}

const csv = read('../docs/baseline/media.csv');
check(digest(csv) === '5cb29443399cc886136f56dd850fe783e67ba78aa6a358d0bffa2129b3d54506' &&
    digest(read('../docs/baseline/anchors.csv')) === '0b9c4f2d14013e6350a402dacbf912c1d8b7186b92b8f47b0ce54fefec034bc9',
'baseline', 'unexpected revision');
export const placements = csv.trimEnd().split('\n').slice(1).map(row => {
    const [order, anchor, kind, path, bytes, sha256] = row.split(',');
    const serial = order.padStart(3, '0');
    check(kind === 'image' || kind === 'video', 'media', 'invalid type');
    return { id: 'M-' + serial, sourceRef: 'REF-MEDIA' + serial,
        storyId: baseline.find(s => s.legacyAnchor === anchor)!.id, kind, path, bytes: Number(bytes), sha256 } as const;
});

export function positions(entries: Entry[]) {
    return entries.flatMap(entry => entry.blocks.flatMap((b, i) => 'mediaId' in b ?
        [{ id: b.mediaId, storyId: entry.id, block: i + 1, kind: b.kind === 'video' ? 'video' : 'image' }] : []));
}

export async function originals(root: string, entries: Entry[]) {
    const uses = positions(entries);
    check(uses.length === placements.length, 'media', 'wrong count');
    const result: Original[] = [];
    for (const [i, m] of placements.entries()) {
        const use = uses[i];
        check(use.id === m.id && use.storyId === m.storyId && use.kind === m.kind, m.id, 'wrong placement');
        const { bytes, metadata } = await inspectAsset(root, m);
        check(bytes.length === m.bytes, m.id, 'wrong length');
        result.push(original.parse({ ...m, ...metadata, block: use.block }));
    }
    return result;
}

export async function loadCorpus(root: string) {
    check(realpathSync(root) === resolve(root), 'input', 'unexpected symlink');
    const file = (name: string) => {
        const path = join(root, name);
        check(lstatSync(path).isFile(), 'input', 'expected regular file');
        return read(path);
    };
    const paths = readdirSync(root, { recursive: true, withFileTypes: true }).filter(f => !f.isDirectory());
    const expected = ['inputs.json', 'media.json', 'missing.json',
        ...baseline.flatMap(s => [s.id + '.json', s.id + '.md']), ...placements.map(m => 'public/' + m.path)];
    deepStrictEqual(paths.map(f => {
        check(f.isFile(), 'corpus', 'unexpected symlink');
        return join(f.parentPath, f.name).slice(root.length + 1);
    }).sort(), expected.sort());
    const entries = baseline.map(s => {
        const meta = record.parse(JSON.parse(file(s.id + '.json')));
        deepStrictEqual({ ...meta, ...s, template: 'templates/blocks/stories/' + s.legacyAnchor + '.pug',
            sourceRef: 'REF-STORY' + s.id.slice(3) }, meta);
        return { ...meta, blocks: readBody(file(s.id + '.md')) };
    });
    const media = await originals(join(root, 'public'), entries);
    deepStrictEqual(JSON.parse(file('media.json')), media);
    return { entries, media: new Map(media.map(m => [m.id, m])) };
}
