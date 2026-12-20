import { deepStrictEqual } from 'node:assert';
import { readFileSync, readdirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { digest, verifyAssets } from '../src/lib/assets.ts';
import { check } from '../src/lib/graph.ts';
import { framePng, inspectVideo } from '../src/lib/video.ts';
import { read, placements } from './corpus.ts';
import { binaries, inputs, projection, type Record06 } from './media.ts';
import { isLossless, settings, verifyImage, widths, type File } from './variants.ts';

export type View = { id: string, ru: string, files: File[], poster?: File };
export function view(row: Record06): View {
    return { id: row.id, ru: row.ru, files: row.files, poster: 'poster' in row ? row.poster.file : undefined };
}

export function inventory(dir: string, expected: string[]) {
    check(realpathSync(dir) === dir, 'media', 'symlink');
    const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter(f => !f.isDirectory());
    deepStrictEqual(files.map(f => {
        check(f.isFile(), dir, 'irregular file');
        return join(f.parentPath, f.name).slice(dir.length + 1);
    }).sort(), expected.sort());
}

export function readFile(dir: string, id: string, f: File, format: string, width: number, height: number) {
    const path = 'media/' + id.toLowerCase() + '-' + width + '-' + f.sha256 + '.' + format;
    check(/^[a-f0-9]{64}$/.test(f.sha256) && f.path === path && f.width === width && f.height === height &&
        f.format === format && f.mime === (format === 'mp4' ? 'video/' : 'image/') + format, id, 'bad variant');
    const file = join(dir, path);
    check(realpathSync(file) === file, id, 'symlink');
    const data = readFileSync(file);
    check(data.length === f.bytes && digest(data) === f.sha256, id, 'changed bytes');
    return data;
}

export async function checkRun(root: string, run: string, dist?: string, pages: string[] = []) {
    check(/^run-[a-z0-9]+$/.test(run), 'run', 'unsafe');
    const dir = join(root, run);
    const output = dist ?? join(dir, 'public');
    const { rows, mode, registry, ...meta } = JSON.parse(read(join(dir, 'manifest.json')));
    deepStrictEqual(meta, { node: process.version, settings, versions: sharp.versions, tools: binaries() });
    const data = await inputs(root, mode);
    check(data.registry === registry && rows.length === placements.length, 'manifest', 'rights or count');
    const paths: string[] = [];
    const redirects = JSON.parse(read(join(dir, 'redirects.json')));
    check(redirects.length === placements.length, 'redirects', 'count');
    for (const [i, m] of data.originals.entries()) {
        const row: Record06 = rows[i];
        const d = data.decisions[i];
        deepStrictEqual({ ...row, ...m, role: d.role, ru: d.ru }, row);
        const src = readFileSync(join(data.input, 'public', m.path));
        check(digest(src) === m.sha256, m.id, 'source');
        const files = row.files;
        if (m.kind === 'video' && d.role === 'video') {
            const poster = 'poster' in row ? row.poster : undefined;
            check(files.length === 1 && poster && poster.videoId === m.id && poster.id === d.posterId &&
                poster.frame === d.frame, m.id, 'poster mismatch');
            const mp4 = readFile(output, m.id, files[0], 'mp4', m.width, m.height);
            deepStrictEqual(mp4, src);
            await inspectVideo(mp4, true);
            const frame = framePng(src, d.frame);
            const png = readFile(output, poster.id, poster.file, 'png', m.width, m.height);
            await verifyImage(png, poster.file, await sharp(frame).raw().toBuffer());
            paths.push(poster.file.path);
        } else {
            check(d.role !== 'video' && !('poster' in row), m.id, 'unexpected poster');
            const info = await sharp(src).metadata();
            const lossless = isLossless(info, d.photo);
            const sizes = widths(info.autoOrient.width);
            check(files.length === sizes.length * 3, m.id, 'missing variant');
            let j = 0;
            for (const w of sizes) {
                const ref = await sharp(src).autoOrient().toColourspace('srgb')
                    .resize({ width: w, withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true });
                for (const format of ['avif', 'webp', lossless ? 'png' : 'jpeg']) {
                    const f = files[j++];
                    await verifyImage(readFile(output, m.id, f, format, w, ref.info.height), f, ref.data, lossless);
                }
            }
        }
        paths.push(...files.map(f => f.path));
        const target = files.at(-1)!;
        deepStrictEqual(redirects[i], { from: '/' + placements[i].path, to: '/' + target.path });
        check(digest(readFileSync(join(output, redirects[i].to))) === target.sha256, m.id, 'redirect');
    }
    inventory(output, [...paths, ...pages]);
    if (mode === 'approved') {
        const approved = projection(rows, data);
        deepStrictEqual(JSON.parse(read(join(dir, 'approved.json'))), approved);
        await verifyAssets(approved.media, output);
    }
    return { rows: rows as Record06[], entries: data.entries };
}
