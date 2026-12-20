import { deepStrictEqual } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync, mkdtempSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { digest, verifyAssets } from '../src/lib/assets.ts';
import { check } from '../src/lib/graph.ts';
import { inspectVideo, framePng } from '../src/lib/video.ts';
import { dataset, use } from '../src/lib/schema.ts';
import { authorize } from './rights.ts';
import { json, loadCorpus, read, workspace } from './corpus.ts';
import { save, settings, variants } from './variants.ts';
import type { Original } from './model.ts';
import type { Decision } from './rights.ts';

async function generate(dir: string, input: string, m: Original, d: Decision) {
    const bytes = readFileSync(join(input, 'public', m.path));
    check(digest(bytes) === d.sha256, m.id, 'changed source');
    if (d.role === 'video') {
        check(m.kind === 'video', m.id, 'type');
        await inspectVideo(bytes, true);
        const poster = await variants(dir, d.posterId, framePng(bytes, d.frame), false, true);
        const file = save(dir, m.id, 'mp4', bytes, m.width, m.height);
        return { ...m, role: d.role, ru: d.ru, files: [file], poster: {
            id: d.posterId, videoId: m.id, frame: d.frame, file: poster.files[0] } };
    }
    const result = await variants(dir, m.id, bytes, d.photo);
    check(result.source.mime === m.mime, m.id, 'source MIME');
    return { ...m, role: d.role, ru: d.ru, ...result };
}

export type Record06 = Awaited<ReturnType<typeof generate>>;
export function projection(rows: Record06[], data: Awaited<ReturnType<typeof inputs>>) {
    const decisions = authorize(data.decisions, data.originals, data.roles, 'approved');
    check(rows.length === decisions.length, 'approval', 'count');
    for (const [i, d] of decisions.entries()) {
        const row = rows[i];
        deepStrictEqual({ ...row, ...data.originals[i], role: d.role, ru: d.ru }, row);
        if (d.role === 'video') check('poster' in row && row.poster.id === d.posterId &&
            row.poster.frame === d.frame && row.poster.videoId === d.id, d.id, 'poster identity');
    }
    const media = [];
    for (const r of rows) {
        const asset = (id: string, sourceRef: string, f: Record06['files'][number]) => ({
            id, sourceRef, width: f.width, height: f.height, path: f.path, sha256: f.sha256,
            mime: f.mime, status: 'approved',
        });
        const base = asset(r.id, r.sourceRef, r.files.at(-1)!);
        if (r.kind === 'video' && r.poster) {
            media.push({ ...base, kind: 'video', durationSeconds: r.durationSeconds,
                posterId: r.poster.id, posterFrame: r.poster.frame },
            { ...asset(r.poster.id, 'REF-POSTER' + r.poster.id.slice(2), r.poster.file), kind: 'image' });
        } else media.push({ ...base, kind: 'image' });
    }
    const uses = projectUses(rows);
    return { media: dataset.shape.media.parse(media), uses };
}

export function projectUses(rows: Pick<Record06, 'id' | 'storyId' | 'block' | 'role' | 'ru'>[]) {
    const orders = new Map<string, number>();
    return rows.map(r => {
        const position = { storyId: r.storyId, block: r.block, role: r.role };
        if (r.role === 'video') return { ...position, mediaId: r.id, alternative: { ru: r.ru } };
        const order = (orders.get(r.storyId) ?? 0) + 1;
        orders.set(r.storyId, order);
        return { ...position, image: use.parse({
            mediaId: r.id, role: 'illustration', order, alt: { ru: r.ru },
        }) };
    });
}

export async function inputs(root: string, mode: string) {
    const input = join(root, 'input');
    const sums = read(join(root, 'reports/input.sha256'));
    const { entries, media } = await loadCorpus(input);
    const names = readdirSync(input, { recursive: true, withFileTypes: true }).filter(f => f.isFile())
        .map(f => join(f.parentPath, f.name).slice(input.length + 1)).sort();
    const actual = names.map(path => digest(readFileSync(join(input, path))) + '  ./' + path + '\n').join('');
    check(names.length === 248 && actual === sums, 'input', 'import changed');
    const originals = [...media.values()];
    const roles = originals.map(m => {
        const b = entries.find(e => e.id === m.storyId)!.blocks[m.block - 1];
        return b.kind === 'image' ? 'illustration' : b.kind;
    });
    const rights = read(join(root, 'rights.json'));
    const decisions = authorize(JSON.parse(rights), originals, roles, mode);
    return { input, entries, roles, originals, decisions, registry: digest(rights) };
}

async function main() {
    process.umask(0o077);
    const root = workspace(process.env.LEV_PRIVATE!);
    const [name, mode] = process.argv.slice(2);
    check(/^run-[a-z0-9]+$/.test(name), 'run', 'unsafe path');
    const tools = binaries();
    const data = await inputs(root, mode);
    const { input, originals, decisions, registry } = data;
    const dest = join(root, name);
    mkdirSync(dest);
    const stage = mkdtempSync(join(root, '.preparing-'));
    const dir = join(stage, 'public');
    mkdirSync(join(dir, 'media'), { recursive: true });
    const rows: Record06[] = [];
    for (let i = 0; i < originals.length; i += 4) {
        rows.push(...await Promise.all(originals.slice(i, i + 4).map((m, j) => generate(dir, input, m, decisions[i + j]))));
    }
    const write = (file: string, value: unknown) => writeFileSync(join(stage, file), json(value), { flag: 'wx' });
    if (mode === 'approved') {
        const approved = projection(rows, data);
        await verifyAssets(approved.media, dir);
        write('approved.json', approved);
    }
    write('redirects.json', rows.map(m => ({ from: '/' + m.path, to: '/' + m.files.at(-1)!.path })));
    write('manifest.json', { mode, registry, settings, node: process.version, tools, versions: sharp.versions, rows });
    renameSync(stage, dest);
}

if (import.meta.main) await main();

export function binaries() {
    return ['ffmpeg', 'ffprobe'].map(tool => {
        const path = execFileSync('which', [tool], { encoding: 'utf8' }).trim();
        const sha256 = digest(readFileSync(path));
        check(read('tests/media-tools.sh').includes(sha256 + '  ' + tool + '\n'), tool, 'unexpected binary');
        return { tool, sha256, version: execFileSync(tool, ['-version'], { encoding: 'utf8' }).split('\n')[0] };
    });
}
