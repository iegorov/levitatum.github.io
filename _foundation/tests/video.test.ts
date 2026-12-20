import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { sample } from '../src/content/sample.ts';
import { digest, verifyAssets } from '../src/lib/assets.ts';
import { variants } from '../tools/variants.ts';
import { framePng, inspectVideo } from '../src/lib/video.ts';
import { dataset } from '../src/lib/schema.ts';

test('release verification decodes MP4 and rejects invalid inputs', async t => {
    const root = mkdtempSync(join(tmpdir(), 'lev05-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    copyFileSync('src/sample.png', join(root, 'sample.png'));
    const file = join(root, 'clip.mp4');
    function make(...options: string[]) {
        execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', ...options, '-movflags', '+faststart', '-y', file]);
        return readFileSync(file);
    }
    const bytes = make('color=size=32x16:rate=5', '-frames:v', '3', '-c:v', 'libx264');
    const data = sample();
    const clip = { ...data.media[0], id: 'M-002', kind: 'video' as const, mime: 'video/mp4' as const,
        path: 'clip.mp4', sha256: digest(bytes), posterFrame: 0, posterId: 'M-001', durationSeconds: 0.6 };
    await assert.rejects(verifyAssets([clip, data.media[0]], root), /unrelated poster/);
    mkdirSync(join(root, 'media'));
    const { files: [poster] } = await variants(root, 'M-001', framePng(bytes, 0), false, true);
    data.media[0].path = poster.path;
    data.media[0].sha256 = poster.sha256;
    data.media.push(clip);
    await assert.rejects(verifyAssets([{ ...data.media[0], sha256: 'f'.repeat(64) }, clip], root));
    await verifyAssets(data.media, root);
    assert.equal((await inspectVideo(bytes)).frames, 3);
    for (const change of [{ width: 33 }, { height: 5 }, { durationSeconds: 1 },
        { sha256: '0'.repeat(64) }, { posterFrame: 3 }, { posterId: 'M-099' }, { posterId: undefined }, { status: undefined }]) {
        const altered = Object.assign({ ...clip }, change);
        await assert.rejects(verifyAssets([data.media[0], altered], root));
    }
    assert.throws(() => dataset.parse({ ...data, media: [{ ...clip, posterFrame: 0, posterId: undefined }] }));
    const truncated = bytes.subarray(0, -50);
    writeFileSync(file, truncated);
    await assert.rejects(verifyAssets([data.media[0], { ...clip, sha256: digest(truncated) }], root), /ffmpeg|decode/);
    await assert.rejects(inspectVideo(readFileSync('src/sample.png')));
    await assert.rejects(inspectVideo(make('anullsrc', '-t', '0.2', '-c:a', 'aac')));
    await assert.rejects(inspectVideo(make('color=size=32x16', '-frames:v', '2', '-c:v', 'mpeg4')));
    const saved = process.env.PATH;
    try {
        process.env.PATH = root;
        await assert.rejects(inspectVideo(bytes), /ENOENT/);
    } finally {
        process.env.PATH = saved;
    }
});
