import { readFile, realpath } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import type { Data } from './schema.ts';
import { check } from './graph.ts';

export async function verifyAssets(media: Data['media']) {
    for (const asset of media) {
        try {
            const path = await realpath(resolve('src', asset.path));
            check(path.startsWith(resolve('src') + sep), asset.id, 'outside source');
            const bytes = await readFile(path);
            check(createHash('sha256').update(bytes).digest('hex') === asset.sha256, asset.id, 'checksum');
            if (asset.kind === 'image') {
                const { width, height, format } = await sharp(bytes).metadata();
                check(width === asset.width && height === asset.height && asset.mime === 'image/' + format,
                    asset.id, 'image mismatch');
            }
        } catch {
            throw Error(asset.id + '.path/sha256/metadata: missing or inconsistent asset');
        }
    }
}
