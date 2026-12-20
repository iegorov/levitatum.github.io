import { defineConfig } from 'astro/config';
import { lstatSync } from 'node:fs';
import { join } from 'node:path';
import { workspace, loadCorpus } from './tools/corpus.ts';

// Run before Astro may empty outDir or copy anything from publicDir.
const root = workspace(process.env.LEV_PRIVATE);
if (lstatSync(join(root, 'proof-dist'), { throwIfNoEntry: false })) {
    throw Error('proof-dist must be new');
}
await loadCorpus(join(root, 'corpus-a'));
export default defineConfig({
    srcDir: './proof',
    outDir: '../proof-dist',
    publicDir: '../corpus-a/public',
    compressHTML: false,
    output: 'static',
});
