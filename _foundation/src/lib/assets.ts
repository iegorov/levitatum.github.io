import { readFile, realpath } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import type { Data } from './schema.ts';
import { check } from './graph.ts';

export async function verifyAssets(media: Data['media']) {
    for (const asset of media) {
        check(asset.kind === 'image', asset.id + '.kind', 'video metadata verification unavailable');
        const path = await realpath(resolve('src', asset.path)).catch(() => undefined);
        check(path && path.startsWith(resolve('src') + sep), asset.id + '.path', 'missing or outside src');
        const bytes = await readFile(path).catch(() => undefined);
        check(bytes, asset.id + '.path', 'unreadable');
        check(createHash('sha256').update(bytes).digest('hex') === asset.sha256, asset.id + '.sha256', 'mismatch');
        const meta = await sharp(bytes).metadata().catch(() => undefined);
        check(meta && meta.width === asset.width && meta.height === asset.height && asset.mime === 'image/' + meta.format,
            asset.id + '.metadata', 'invalid image or dimensions/format mismatch');
    }
}
