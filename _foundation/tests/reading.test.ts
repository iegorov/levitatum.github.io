import assert from 'node:assert/strict';
import { test } from 'node:test';
import { editorial, sample } from '../reading/data.ts';
import { record, markdown, readBody } from '../tools/model.ts';
import { storyHref } from '../src/lib/routes.ts';
import { expected } from './expected.ts';

test('reading fixtures round trip through the LEV-05 record and literary parser', () => {
    const { entries, copy } = sample();
    assert.deepEqual(editorial.parse(copy), copy);
    for (const { blocks, ...entry } of entries) {
        assert.deepEqual(record.parse(entry), entry);
        assert.deepEqual(readBody(markdown(blocks)), blocks);
    }
});

test('the independent route ledger resolves both legacy entries to one destination per story', () => {
    const { entries } = sample();
    const destinations = new Map(entries.map(e => [e.legacyAnchor, storyHref(e)]));
    assert.equal(destinations.size, 58);
    for (const { id, href } of expected) {
        for (const entry of ['/', '/index.html']) {
            const hash = new URL(entry + '#' + id, 'http://localhost').hash;
            assert.equal(destinations.get(hash.slice(1)), href);
        }
    }
});

test('editorial copy rejects missing, duplicated, invented or misordered starting points and extra fields', () => {
    const { copy } = sample();
    for (const start of [[], ['ST-001', 'ST-001'], ['ST-001', 'ST-999'], ['ST-002', 'ST-001']]) {
        assert(!editorial.safeParse({ ...copy, start }).success);
    }
    for (const patch of [{ author: ' ' }, { contact: 'test' }, { cover: '../' }]) {
        assert(!editorial.safeParse({ ...copy, ...patch }).success);
    }
});
