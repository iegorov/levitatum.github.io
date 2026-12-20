import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import sharp from 'sharp';
import { digest } from '../src/lib/assets.ts';
import { use } from '../src/lib/schema.ts';
import { sample } from '../src/content/sample.ts';
import { inventory, readFile } from '../tools/check-media.ts';
import { projectUses } from '../tools/media.ts';
import { normalize } from '../tools/normalize.ts';
import { authorize } from '../tools/rights.ts';
import { original } from '../tools/model.ts';
import { variants, verifyImage, widths } from '../tools/variants.ts';

function scratch(t: test.TestContext) {
    const dir = mkdtempSync(join(tmpdir(), 'lev06-'));
    t.after(() => rmSync(dir, { force: true, recursive: true }));
    mkdirSync(join(dir, 'media'));
    return dir;
}

test('approved decisions bind each placement, control and byte identity', () => {
    const { status, ...source } = sample().media[0];
    const m = original.parse({ ...source, storyId: 'ST-001', block: 1, bytes: 123 });
    const d = { id: m.id, storyId: m.storyId, block: m.block, path: m.path, sha256: m.sha256,
        sourceRef: m.sourceRef, revision: 'e17829a4cea18a2e424367a4d539f6d09b2fcc39',
        holder: 'Example', basis: 'Example', date: '2026-01-01', responsible: 'Example',
        restrictions: 'Example', identity: true, transform: true, publish: 'confirmed', photo: false,
        approval: { by: 'Example', date: '2026-01-01', evidence: 'Example' },
        ru: 'Синий квадрат', role: 'illustration', status };
    const run = (change: object) => authorize([{ ...d, ...change }], [m], ['illustration'], 'approved');
    assert.deepEqual(run({}), [d]);
    for (const patch of [{ status: 'review' }, { publish: 'pending' }, { identity: false }, { transform: false },
        { approval: undefined }, { sha256: '0'.repeat(64) }, { path: '../x' }, { block: 2 }, { role: 'answer' },
        { private: true }, { ru: '' }, { ru: 'x.jpg' }, { storyId: 'ST-002' }]) assert.throws(() => run(patch));
});

test('decorative reason, empty alt and absent caption', () => {
    const base = { mediaId: 'M-001', order: 1, role: 'illustration', alt: { ru: 'Квадрат' } };
    use.parse(base);
    const decorative = { ...base, role: 'decorative', alt: { ru: '' }, reason: 'Орнамент' };
    use.parse(decorative);
    for (const bad of [{ ...base, alt: decorative.alt }, { ...decorative, reason: '' }, { ...decorative, alt: base.alt }]) {
        assert.throws(() => use.parse(bad));
    }
});

test('small transparent graphic retains invisible RGB and alpha in all formats', async t => {
    const dir = scratch(t);
    const pixels = Buffer.from([255, 99, 80, 0, 88, 77, 88, 123]);
    const input = await sharp(pixels, { raw: { width: 2, height: 1, channels: 4 } }).png().toBuffer();
    const { files } = await variants(dir, 'M-001', input, true);
    assert.deepEqual(files.map(f => f.format), ['avif', 'webp', 'png']);
    for (const f of files) await verifyImage(readFile(dir, 'M-001', f, f.format, 2, 1), f, pixels);
    await assert.rejects(variants(dir, 'M-001', input, true), /EEXIST/);
    await assert.rejects(variants(dir, 'M-002', input.subarray(0, 20), true));
    assert.throws(() => inventory(dir, files.slice(1).map(f => f.path)));
    assert.throws(() => readFile(dir, 'M-001', { ...files[0], path: '../other' }, 'avif', 2, 1));
    writeFileSync(join(dir, files[0].path), 'changed');
    assert.throws(() => readFile(dir, 'M-001', files[0], 'avif', 2, 1));
});

test('orientation, profile and personal EXIF with GPS removed, deterministic sizes', async t => {
    const dir = scratch(t);
    const input = await sharp({ create: { width: 22, height: 400, channels: 3, background: 'red' } })
        .withMetadata({ orientation: 6 }).withExifMerge({ IFD0: { Artist: 'TestOwner' },
            IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '1/1 2/1 3/1' } }).jpeg().toBuffer();
    const metadata = await sharp(input).metadata();
    assert.ok(metadata.exif?.includes('TestOwner') && metadata.exif.includes(Buffer.from('2588040001000000', 'hex')));
    assert.equal(metadata.orientation, 6);
    const result = await variants(dir, 'M-001', input, true);
    assert.deepEqual(result, await variants(scratch(t), 'M-001', input, true));
    assert.deepEqual(result.files.map(f => f.width), [320, 320, 320, 400, 400, 400]);
    assert.equal(result.files.at(-1)?.height, 22);
    assert.deepEqual(widths(2000), [320, 640, 960, 1280]);
    assert.deepEqual(widths(736), [320, 736]);
    assert.deepEqual(widths(330), [330]);
    for (const f of result.files) assert.ok(!readFileSync(join(dir, f.path)).includes('TestOwner'));
    const file = { ...result.files.at(-1)!, width: 22, height: 400, bytes: input.length, sha256: digest(input) };
    await assert.rejects(verifyImage(input, file, Buffer.alloc(0), false), /metadata/);
});

test('opaque lossy graphics use lossy AVIF/WebP/JPEG and enforce RMS bound', async t => {
    const dir = scratch(t);
    const input = await sharp({ create: { width: 736, height: 120, channels: 3, background: { r: 240, g: 220, b: 190 } } })
        .jpeg({ quality: 85 }).toBuffer();
    const { files, maxRms } = await variants(dir, 'M-001', input, false);
    assert.deepEqual(files.map(f => [f.width, f.format]), [
        [320, 'avif'], [320, 'webp'], [320, 'jpeg'],
        [736, 'avif'], [736, 'webp'], [736, 'jpeg'],
    ]);
    assert.ok(maxRms < 4);
    const dark = Buffer.alloc(320 * 52 * 3, 0);
    await assert.rejects(verifyImage(readFile(dir, 'M-001', files[0], 'avif', 320, 52), files[0], dark, false), /excessive/);
});

test('real Astro picture and video HTML, strict order, responsive candidates and alternatives', async t => {
    const cwd = scratch(t);
    symlinkSync(resolve('node_modules'), join(cwd, 'node_modules'), 'dir');
    mkdirSync(join(cwd, 'src/pages'), { recursive: true });
    cpSync('proof/Media.astro', join(cwd, 'src/Media.astro'));
    cpSync('package.json', join(cwd, 'package.json'));
    const { files } = await variants(cwd, 'M-001', readFileSync('src/sample.png'), false);
    const image = { id: 'M-001', files, ru: 'Прямоугольник' };
    const video = { id: 'M-002', files: [{ ...files[2], path: 'clip.mp4' }], poster: files[2], ru: 'Круг движется' };
    writeFileSync(join(cwd, 'src/input.json'), JSON.stringify({ image, video }));
    writeFileSync(join(cwd, 'src/pages/index.astro'), `---
import Media from '../Media.astro';
import data from '../input.json';
---
<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>T</title></head>
<body><Media item={data.image} first={true} /><Media item={data.video} first={false} /></body></html>`);
    execFileSync('npm', ['run', 'build'], { cwd });
    const html = readFileSync(join(cwd, 'dist/index.html'), 'utf8');
    const run = (s: string) => normalize(s, '<img data-media="M-001"><video data-media="M-002"></video>', [image, video]);
    run(html);
    for (const key of ['srcset', '32w', 'sizes', 'fetchpriority', 'poster', 'Круг', 'alt=', 'controls', files[2].path]) {
        assert.throws(() => run(html.replace(key, 'invalid')));
    }
});

test('image order spans blocks and answers, skips videos and resets per story', () => {
    const roles = ['illustration', 'video', 'answer', 'illustration'] as const;
    const uses = projectUses(roles.map((role, i) => ({ role, id: 'M-00' + (i + 1),
        storyId: i === 3 ? 'ST-002' : 'ST-001', block: i + 1, ru: 'Пример' })));
    assert.deepEqual(uses.map(u => 'image' in u ? u.image.order : undefined), [1, undefined, 2, 1]);
    assert.equal(uses[2].role, 'answer');
});
