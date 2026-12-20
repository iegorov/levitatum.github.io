import { book } from './reading/data.ts';
import { robots, sitemap } from './reading/seo.ts';
import { verifyGallery } from './tools/gallery.ts';
import { readFile } from './tools/check-media.ts';
import { defineConfig } from 'astro/config';
import { lstatSync, readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';
import { join } from 'node:path';
import { workspace, read } from './tools/corpus.ts';
import { checkRun } from './tools/check-media.ts';
import { digest } from './src/lib/assets.ts';

const root = process.env.LEV_PRIVATE && workspace(process.env.LEV_PRIVATE);
const name = process.env.LEV_OUTPUT;
if (process.env.LEV_CATALOG && (!root || process.env.LEV_CATALOG !== '1'))
    throw Error('Private catalog workspace required');
let gallery = [];
if (root) {
    if (!/^reading-[a-z0-9]+$/.test(name ?? '') || lstatSync(join(root, name), { throwIfNoEntry: false }))
        throw Error('New reading output required');
    const run = process.env.LEV_RUN;
    if (run !== 'run-a' || JSON.parse(read(join(root, run, 'manifest.json'))).mode !== 'approved')
        throw Error('Approved media required');
    await checkRun(root, run);
    if (process.env.LEV_CATALOG === '1') {
        if (!/^https:\/\/vk\.me\/[a-zA-Z0-9_]+$/.test(read(join(root, 'verified-destination.txt')).trim()))
            throw Error('Verified community required');
        gallery = await verifyGallery(root);
    }
}
const font = readFileSync(root ? '../Neucha-Regular.ttf' : '../assets/fonts/Neucha-Regular.ttf');
if (digest(font) !== '320cbccd2e469eb190975cfbf3b285f460151b7f89707a947a74a1d46e7c5c39')
    throw Error('Unexpected Neucha font');
export default defineConfig({
    srcDir: './reading',
    outDir: root ? '../' + name : './dist-reading',
    publicDir: root ? '../run-a/public' : './reading/empty',
    output: 'static',
    compressHTML: false,
    integrations: [
        {
            name: 'reading-assets',
            hooks: {
                'astro:build:done': async ({ dir }) => {
                    if (!root || process.env.LEV_CATALOG === '1') {
                        writeFileSync(new URL('sitemap.xml', dir), sitemap(await book()));
                        writeFileSync(new URL('robots.txt', dir), robots);
                    }
                    writeFileSync(new URL('Neucha-Regular.ttf', dir), font);
                    writeFileSync(new URL('Neucha-OFL.txt', dir), read('reading/Neucha-OFL.txt'));
                    for (const row of gallery) {
                        for (const f of row.files) {
                            const bytes = readFile(join(root, 'gallery-a'), row.id, f, f.format, f.width, f.height);
                            writeFileSync(new URL(f.path, dir), bytes, { flag: 'wx' });
                        }
                    }
                    if (!root)
                        for (const format of ['avif', 'webp', 'png']) {
                            const bytes = await sharp('src/sample.png').toFormat(format).toBuffer();
                            writeFileSync(new URL('sample.' + format, dir), bytes);
                        }
                },
            },
        },
    ],
});
