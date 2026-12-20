import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Regular descriptors work in restricted environments without socket pairs.
export function failure(command: string, args: string[], cwd: string, input = '') {
    const dir = mkdtempSync(join(tmpdir(), 'lev-check-'));
    const log = join(dir, 'output');
    const source = join(dir, 'input');
    try {
        writeFileSync(source, input);
        const stdin = openSync(source, 'r');
        const out = openSync(log, 'w');
        try {
            const result = spawnSync(command, args, { cwd, timeout: 60000, stdio: [stdin, out, out] });
            assert.ifError(result.error);
            assert.equal(result.status, 1);
            return readFileSync(log, 'utf8');
        } finally {
            closeSync(stdin);
            closeSync(out);
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}
