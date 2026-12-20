import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { z } from 'zod';
import { check } from './graph.ts';

const stream = z.object({
    codec_type: z.string(), codec_name: z.string(), width: z.number().optional(),
    height: z.number().optional(), nb_frames: z.string().optional(),
    disposition: z.object({ attached_pic: z.number() }),
});
const probe = z.object({
    streams: z.array(stream),
    format: z.object({
        format_name: z.literal('mov,mp4,m4a,3gp,3g2,mj2'),
        duration: z.coerce.number().positive(),
        tags: z.object({ major_brand: z.enum(['isom', 'iso2', 'mp41', 'mp42']) }),
    }),
});

async function run(tool: string, args: string[]) {
    const { stdout, stderr } = await promisify(execFile)(tool, [
        '-v', 'error', '-protocol_whitelist', 'file', '-f', 'mov', ...args,
    ], { timeout: 60000 });
    check(!stderr, tool, 'decode error');
    return stdout;
}

// Use a seekable snapshot of exactly the bytes that passed the digest check.
export async function inspectVideo(bytes: Buffer) {
    check(bytes.toString('latin1', 4, 8) === 'ftyp', 'video', 'missing MP4 header');
    const dir = await mkdtemp(join(tmpdir(), 'lev-video-'));
    const file = join(dir, 'input.mp4');
    try {
        await writeFile(file, bytes, { mode: 0o600 });
        const raw = await run('ffprobe', ['-show_format', '-show_streams', '-of', 'json', file]);
        const { streams, format } = probe.parse(JSON.parse(raw));
        const videos = streams.filter(s => s.codec_type === 'video');
        check(videos.length === 1 && videos[0].codec_name === 'h264' && !videos[0].disposition.attached_pic,
            'video', 'expected one H.264 stream');
        const { width, height, nb_frames } = videos[0];
        check(width && height && width > 0 && height > 0 && Number(nb_frames) > 0, 'video', 'invalid metadata');
        const progress = await run('ffmpeg', ['-nostdin', '-xerror', '-err_detect', 'explode', '-i', file,
            '-map', '0:v:0', '-vsync', '0', '-progress', 'pipe:1', '-f', 'null', '-']);
        const frames = Number([...progress.matchAll(/^frame=\s*(\d+)$/gm)].at(-1)?.[1]);
        check(progress.trimEnd().endsWith('progress=end') && frames === Number(nb_frames), 'video', 'incomplete decode');
        return { width, height, durationSeconds: format.duration, frames, brand: format.tags.major_brand,
            audio: streams.some(s => s.codec_type === 'audio'), codec: videos[0].codec_name };
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}
