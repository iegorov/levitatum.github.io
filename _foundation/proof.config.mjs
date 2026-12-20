import { defineConfig } from 'astro/config';
import { lstatSync } from 'node:fs';
import { join } from 'node:path';
import { checkRun } from './tools/check-media.ts';
import { workspace, loadCorpus } from './tools/corpus.ts';

// Run before Astro may empty outDir or copy anything from publicDir.
const root = workspace(process.env.LEV_PRIVATE);
const run = process.env.LEV_RUN;
const output = run ? 'proof-' + run : 'proof-dist';
if (lstatSync(join(root, output), { throwIfNoEntry: false })) {
    throw Error('proof-dist must be new');
}
if (run) await checkRun(root, run);
else await loadCorpus(join(root, 'corpus-a'));
export default defineConfig({
    srcDir: './proof',
    outDir: '../' + output,
    publicDir: run ? '../' + run + '/public' : '../corpus-a/public',
    compressHTML: false,
    output: 'static',
});
