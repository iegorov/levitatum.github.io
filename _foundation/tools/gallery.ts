import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { dataset } from '../src/lib/schema.ts';
import { inspectAsset } from '../src/lib/assets.ts';
import { check } from '../src/lib/graph.ts';
import { variants, settings, fineSettings } from './variants.ts';
import { workspace, read, json } from './corpus.ts';
import sharp from 'sharp';
import { inventory, readFile } from './check-media.ts';
import { verifyImage, widths, isLossless } from './variants.ts';

const photo = dataset.shape.media.element.options[0].extend({
    ownerId: z.union([dataset.shape.works.element.shape.id, dataset.shape.workshops.element.shape.id]),
    transform: z.literal(true),
    fine: z.literal(true).optional(),
    role: z.enum(['cover', 'detail']),
    alt: z.string().trim().min(1),
});
export function admissions(value: unknown) {
    const parsed = z.array(photo).safeParse(value);
    check(parsed.success, 'gallery', 'invalid admission at row ' + String(parsed.error?.issues[0].path[0] ?? ''));
    for (const field of ['id', 'sha256', 'sourceRef', 'path'] as const)
        check(new Set(parsed.data.map((p) => p[field])).size === parsed.data.length, field, 'duplicate');
    for (const p of parsed.data) check(Number(p.id.slice(2)) > 172, p.id, 'reserved');
    return parsed.data;
}

export async function generate(root: string, name: string) {
    check(/^gallery-[a-z0-9]+$/.test(name), 'gallery', 'invalid output');
    const photos = admissions(JSON.parse(read(join(root, 'photos.json'))));
    const dir = join(root, name);
    mkdirSync(dir);
    mkdirSync(join(dir, 'media'));
    const rows = [];
    for (const p of photos) {
        const { bytes, metadata } = await inspectAsset(join(root, 'originals'), p);
        check(
            metadata.mime === p.mime && metadata.width === p.width && metadata.height === p.height,
            p.id,
            'source mismatch',
        );
        rows.push({ ...p, ...(await variants(dir, p.id, bytes, p.mime !== 'image/png', false, p.fine)) });
    }
    writeFileSync(join(dir, 'manifest.json'), json({ settings, fineSettings, rows }), { flag: 'wx' });
    return rows;
}
export type Gallery = Awaited<ReturnType<typeof generate>>;
if (import.meta.main) await generate(workspace(process.env.LEV_PRIVATE!), process.argv[2]);


export async function verifyGallery(root: string, output = join(root, 'gallery-a')) {
    const dir = join(root, 'gallery-a');
    const raw = read(join(dir, 'manifest.json'));
    check(raw === read(join(root, 'gallery-b/manifest.json')), 'gallery', 'runs differ');
    const manifest = JSON.parse(raw);
    const photos = admissions(JSON.parse(read(join(root, 'photos.json'))));
    const rows: Gallery = manifest.rows;
    check(
        json(fineSettings) === json(manifest.fineSettings) &&
            json(settings) === json(manifest.settings) &&
            rows.length === photos.length,
        'gallery',
        'unexpected manifest',
    );
    const paths = ['manifest.json'];
    for (const [i, p] of photos.entries()) {
        const { files, source, maxRms, ...record } = rows[i];
        check(json(p) === json(record), p.id, 'admission mismatch');
        const { bytes, metadata } = await inspectAsset(join(root, 'originals'), p);
        const image = sharp(bytes, { failOn: 'warning' });
        const m = await image.metadata();
        check(
            metadata.width === p.width &&
                metadata.height === p.height &&
                metadata.mime === p.mime &&
                source.orientation === (m.orientation ?? 1) &&
                source.alpha === m.hasAlpha,
            p.id,
            'source changed',
        );
        const lossless = isLossless(m, p.mime !== 'image/png');
        let j = 0,
            rms = 0;
        for (const width of widths(m.autoOrient.width)) {
            const ref = await image
                .clone()
                .autoOrient()
                .toColourspace('srgb')
                .resize({ width, withoutEnlargement: true })
                .raw()
                .toBuffer({ resolveWithObject: true });
            for (const format of ['avif', 'webp', lossless ? 'png' : 'jpeg']) {
                const f = files[j++];
                const data = readFile(output, p.id, f, format, width, ref.info.height);
                readFile(join(root, 'gallery-b'), p.id, f, format, width, ref.info.height);
                rms = Math.max(
                    rms,
                    await verifyImage(data, f, ref.data, lossless || (p.fine === true && format === 'webp')),
                );
                paths.push(f.path);
            }
        }
        check(j === files.length && rms === maxRms, p.id, 'variant mismatch');
    }
    for (const name of ['gallery-a', 'gallery-b']) inventory(join(root, name), [...paths]);
    return rows;
}
