import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { digest } from '../src/lib/assets.ts';
import { check } from '../src/lib/graph.ts';

export const settings = {
    widths: [320, 640, 960, 1280],
    widthRatio: 0.8,
    maxRms: 4,
    lossy: {
        avif: { quality: 75, effort: 4, chromaSubsampling: '4:4:4' },
        webp: { quality: 88, effort: 4 },
        jpeg: { quality: 90, chromaSubsampling: '4:4:4' },
    },
    lossless: {
        avif: { lossless: true, effort: 1 },
        webp: { lossless: true, exact: true },
        png: {},
    },
};
export const fineSettings = {
    avif: { ...settings.lossy.avif, quality: 86 },
    jpeg: { ...settings.lossy.jpeg, quality: 96 },
    webp: settings.lossless.webp,
};
type Format = 'png' | 'jpeg' | 'avif' | 'webp' | 'mp4';
export type File = {
    path: string, format: Format, mime: string, width: number, height: number, bytes: number, sha256: string,
};

export function isLossless(meta: { format?: string, hasAlpha?: boolean }, photo: boolean, poster = false) {
    return poster || Boolean(meta.hasAlpha) || (!photo && meta.format === 'png');
}

export function widths(native: number) {
    return [...settings.widths.filter(w => w < native), Math.min(native, 1280)]
        .filter((w, i, all) => i === all.length - 1 || w <= all.at(-1)! * settings.widthRatio);
}

export function save(dir: string, id: string, format: Format, bytes: Buffer, width: number, height: number): File {
    check(/^M-\d{3,}$/.test(id), 'id', 'unsafe');
    const sha256 = digest(bytes);
    const path = 'media/' + id.toLowerCase() + '-' + width + '-' + sha256 + '.' + format;
    writeFileSync(join(dir, path), bytes, { flag: 'wx' });
    const mime = (format === 'mp4' ? 'video/' : 'image/') + format;
    return { path, format, mime, width, height, bytes: bytes.length, sha256 };
}

export async function verifyImage(bytes: Buffer, file: File, reference: Buffer, lossless = true) {
    const image = sharp(bytes, { failOn: 'warning' });
    const m = await image.metadata();
    check(m.mediaType === file.mime && m.width === file.width && m.height === file.height &&
        (m.pages ?? 1) === 1 && bytes.length === file.bytes && digest(bytes) === file.sha256, file.path, 'invalid output');
    check(!m.exif && !m.xmp && !m.iptc && !m.icc && !m.comments && !m.tifftagPhotoshop && !m.orientation &&
        !m.hasProfile && !m.xmpAsString, file.path, 'unexpected metadata');
    const pixels = await image.raw().toBuffer();
    check(pixels.length === reference.length, file.path, 'channels');
    if (lossless) {
        check(pixels.equals(reference), file.path, 'lossless pixel mismatch');
        return 0;
    }
    let error = 0;
    for (let i = 0; i < pixels.length; i++) error += (pixels[i] - reference[i]) ** 2;
    const rms = Math.sqrt(error / pixels.length);
    check(rms < settings.maxRms, file.path, 'excessive encoding error');
    return rms;
}

export async function variants(dir: string, id: string, input: Buffer, photo: boolean, poster = false, fine = false) {
    const source = sharp(input, { failOn: 'warning' });
    const m = await source.metadata();
    check(['jpeg', 'png', 'webp'].includes(m.format) && (m.pages ?? 1) === 1 &&
        ['srgb', 'b-w'].includes(m.space) && m.depth === 'uchar', id, 'unsupported source');
    await source.clone().raw().toBuffer();
    const { width, height } = m.autoOrient;
    const lossless = isLossless(m, photo, poster);
    const fallback = lossless ? 'png' : 'jpeg';
    const files: File[] = [];
    let maxRms = 0;
    for (const w of poster ? [width] : widths(width)) {
        const { data, info } = await source.clone().autoOrient().toColourspace('srgb')
            .resize({ width: w, withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true });
        check(info.width === w && Math.abs(info.height - height * w / width) <= 0.51, id, 'resize');
        const formats = poster ? ['png'] as const : ['avif', 'webp', fallback] as const;
        for (const format of formats) {
            const image = sharp(data, { raw: info });
            const options = format === 'png'
                ? settings.lossless.png
                : format === 'jpeg'
                    ? settings.lossy.jpeg
                    : (lossless ? settings.lossless[format] : settings.lossy[format]);
            const output = await image.toFormat(format, fine && !lossless && format !== 'png'
                ? fineSettings[format] : options).toBuffer();
            const file = save(dir, id, format, output, w, info.height);
            maxRms = Math.max(maxRms, await verifyImage(readFileSync(join(dir, file.path)), file, data, lossless || (fine && format === 'webp')));
            files.push(file);
        }
    }
    return { files, maxRms, source: { width: m.width, height: m.height, mime: m.mediaType,
        oriented: { width, height }, orientation: m.orientation ?? 1, space: m.space, alpha: m.hasAlpha,
        profile: m.icc ? digest(m.icc) : null, exif: !!m.exif, xmp: !!m.xmp, iptc: !!m.iptc,
        comments: !!m.comments, photoshop: !!m.tifftagPhotoshop } };
}
