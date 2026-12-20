import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sample } from '../reading/data.ts';
import { example } from '../reading/example.ts';
import { admissions } from '../tools/gallery.ts';
import { generate, verifyGallery } from '../tools/gallery.ts';
import { digest } from '../src/lib/assets.ts';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';

function fixture() {
    const { entries, prepared } = sample();
    return example(entries, prepared.get('M-001')!);
}
test('catalog projects only item identities and derives reverse links', () => {
    const { value, build } = fixture();
    value.items.push({ ...value.items[0], id: 'I-002' });
    const result = build();
    assert.deepEqual(result.world[0].instances, ['I-001', 'I-002']);
    assert.deepEqual(result.world[1].instances, []);
    assert.deepEqual(result.byStory.get('ST-002'), ['W-002']);
    assert.doesNotMatch(JSON.stringify(result), /price|availability|sourceRef|sha256.*approved/);
});
test('catalog rejects incorrect associations, unapproved text and private fields', () => {
    for (const alter of [
        ({ photos }) => (photos[0].ownerId = 'WS-001'),
        ({ photos }) => (photos[0].alt = 'Другая работа'),
        ({ value }) => (value.texts[0].slug = 'main'),
        ({ value }) => (value.texts[0].title = value.texts[1].title),
        ({ value }) => (value.contact.url = 'https://vk.me/other'),
        ({ value }) => (value.texts[0].status = 'draft'),
        ({ value }) => (value.texts[0].slug = value.texts[1].slug),
        ({ value }) => value.works.pop(),
        ({ value }) => value.workshops.pop(),
        ({ value }) => (value.works[0].storyIds = []),
        ({ value }) => Object.assign(value.workshops[0], { storyIds: ['ST-001'] }),
        ({ value }) => Object.assign(value.contact, { secret: 'secret' }),
        ({ value }) => (value.contact.url = 'https://vk.me@example.org/'),
        ({ value }) => (value.contact.url = 'https://vk.me/example?text=private'),
    ] as ((f: ReturnType<typeof fixture>) => unknown)[]) {
        const f = fixture();
        alter(f);
        assert.throws(f.build);
    }
});
test('individual admission and reserved media IDs', () => {
    const { files, ...p } = fixture().photos[0];
    assert(files.length);
    assert.deepEqual(admissions([]), []);
    assert.deepEqual(admissions([p]), [p]);
    for (const change of [
        { id: 'M-172' },
        { transform: false },
        { status: 'draft' },
        { alt: '' },
        { path: '../x.png' },
    ])
        assert.throws(() => admissions([{ ...p, ...change }]));
    assert.throws(() => admissions([p, p]));
});


test('gallery replays approved photos and rejects changed bytes', async (t) => {
    const root = mkdtempSync(join(tmpdir(), 'gallery-'));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    mkdirSync(join(root, 'originals'));
    const jpeg = await sharp('src/sample.png').jpeg().toBuffer();
    const { files, ...p } = fixture().photos[0];
    assert(files.length);
    const record = { ...p, path: 'test.jpg', mime: 'image/jpeg', fine: true, sha256: digest(jpeg) };
    writeFileSync(join(root, 'originals/test.jpg'), jpeg);
    writeFileSync(join(root, 'photos.json'), JSON.stringify([record]));
    const result = await generate(root, 'gallery-a');
    assert.deepEqual(await generate(root, 'gallery-b'), result);
    assert.deepEqual(await verifyGallery(root), result);
    await assert.rejects(generate(root, 'gallery-a'));
    writeFileSync(join(root, 'gallery-a', result[0].files[0].path), jpeg);
    await assert.rejects(verifyGallery(root));
    writeFileSync(join(root, 'photos.json'), JSON.stringify([{ ...record, sha256: '0'.repeat(64) }]));
    await assert.rejects(generate(root, 'gallery-c'));
});
