import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';

test('Astro refuses an orphan even in a clean isolated build', t => {
    const root = mkdtempSync(join(tmpdir(), 'lev04-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const cwd = join(root, '_foundation');
    mkdirSync(cwd);
    for (const file of ['src', 'package.json', 'tsconfig.json', 'astro.config.mjs', '../docs/baseline/anchors.csv']) {
        cpSync(file, join(cwd, file), { recursive: true });
    }
    symlinkSync(resolve('node_modules'), join(cwd, 'node_modules'), 'dir');
    const path = join(cwd, 'src/content/sample.ts');
    writeFileSync(path, readFileSync(path, 'utf8').replace("speciesId: 'E-002'", "speciesId: 'E-999'"));
    const build = spawnSync('npm', ['run', 'build'], { cwd, encoding: 'utf8', timeout: 60000 });
    assert.equal(build.status, 1);
    assert.match(build.stdout + build.stderr, /E-001\.speciesId: invalid species/);
});
