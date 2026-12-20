import { readFile, realpath } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { dataset, type Data } from './schema.ts';
import { check } from './graph.ts';
import { inspectVideo } from './video.ts';

export const digest = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');

type Source = Pick<Data['media'][number], 'id' | 'path' | 'kind' | 'sha256'>;

export async function inspectAsset(root: string, asset: Source) {
    const path = await realpath(resolve(root, asset.path)).catch(() => undefined);
    check(path && path.startsWith(resolve(root) + sep), asset.id + '.path', 'missing or outside src');
    const bytes = await readFile(path).catch(() => undefined);
    check(bytes, asset.id + '.path', 'unreadable');
    check(digest(bytes) === asset.sha256, asset.id + '.sha256', 'mismatch');
    if (asset.kind === 'video') {
        return { bytes, metadata: { mime: 'video/mp4', ...await inspectVideo(bytes) } };
    }
    const image = sharp(bytes, { failOn: 'warning', animated: true });
    const { width, height, format } = await image.metadata();
    await image.raw().toBuffer();
    return { bytes, metadata: { width, height, mime: 'image/' + format } };
}

export async function verifyAssets(media: Data['media'], root = 'src') {
    for (const asset of dataset.shape.media.parse(media)) {
        if (asset.kind === 'video') {
            check(media.some(m => m.id === asset.posterId && m.kind === 'image'), asset.id, 'missing poster');
        }
        const { metadata: meta } = await inspectAsset(root, asset);
        check(meta.width === asset.width && meta.height === asset.height && asset.mime === meta.mime &&
            (asset.kind === 'image' || ('durationSeconds' in meta && asset.durationSeconds === meta.durationSeconds)),
        asset.id + '.metadata', 'dimensions/format/duration mismatch');
    }
}
