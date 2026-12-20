import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sample } from '../reading/data.ts';
import { registry, metadata, alternates } from '../reading/seo.ts';

test('Strict R1 origin and one archive', () => {
    const data = sample();
    for (const bad of [
        'http://levitatum.ru',
        'https://www.levitatum.ru',
        'https://levitatum.world',
        ...['/', ':443', '#', '?query', '.example', '@example.invalid'].map((s) => 'https://levitatum.ru' + s),
    ])
        assert.throws(() => registry(data, bad));
    assert.equal(registry(data).filter((p) => p.path.includes('archive')).length, 1);
    const pages = Object.fromEntries(
        metadata(data).map(({ path, title, description }) => [path, { title, description, image: 'M-001' }]),
    );
    const input = { pages, status: 'approved', verification: 'example' };
    assert.throws(() => metadata(data, { ...input, status: 'draft' }));
    pages['/'].image = 'M-999';
    assert.throws(() => metadata(data, input));
    pages['/'] = pages['/ru/world/'];
    assert.throws(() => metadata(data, input));
    data.collection!.urls[0] = '/';
    assert.throws(() => registry(data));
});

test('Only reciprocal self-inclusive published equivalents', () => {
    const ru = { id: 'ST-001', locale: 'ru', status: 200, published: true, path: '/ru/stories/a/' } as const;
    const en = { ...ru, locale: 'en', path: '/en/stories/b/' } as const;
    const both = [ru, en];
    assert.deepEqual(alternates(ru, both), alternates(en, both));
    assert.deepEqual(
        alternates(en, both).map((a) => a.hreflang),
        ['ru', 'en'],
    );
    for (const change of [
        { status: 301 },
        { status: 404 },
        { id: 'ST-002' },
        { published: false },
        { path: '/en/stories/archive/' },
    ])
        assert.deepEqual(alternates(ru, [ru, { ...en, ...change }]), []);
    assert.deepEqual(alternates(ru, [ru]), []);
});
