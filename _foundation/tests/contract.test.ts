import assert from 'node:assert/strict';
import { failure } from './failure.ts';
import test from 'node:test';
import { sample, frozen } from '../src/content/sample.ts';
import { verifyAssets } from '../src/lib/assets.ts';
import { graph } from '../src/lib/graph.ts';
import { offer, type Data, type Text } from '../src/lib/schema.ts';
import { routes } from '../src/lib/routes.ts';
import { expected } from './expected.ts';

function english(ownerId = 'ST-001', slug = 'sample') {
    return {
        ownerId, locale: 'en', title: 'Example', menuLabel: 'Example', description: 'Example',
        sourceRevision: 3, slug, status: 'published', translationOf: { locale: 'ru', ownerId, sourceRevision: 1 },
    } as const satisfies Text;
}

test('baseline order, unique fragment targets and exact ADR partitions survive sorting', () => {
    const data = sample();
    data.stories.reverse();
    data.texts.reverse();
    const result = routes(data, frozen, 'R1');
    assert.deepEqual(result.toc, expected);
    assert.equal(new Set(result.toc.map(e => e.id)).size, 58);
    assert.equal(new Set(result.toc.map(e => e.href)).size, 58);
    assert.equal(result.pages.get('/ru/stories/archive/')?.articles.length, 50);
    assert.equal(result.pages.size, 17);
    assert.ok(!result.pages.has('/ru/'));
    assert.equal(result.href('ST-059', 'ru'), undefined);
    assert.equal(result.href('WS-001', 'ru'), undefined);

});

test('sample may omit unrelated stories, full release cannot', () => {
    const data = sample();
    data.stories.pop();
    data.texts.splice(57, 1);
    assert.equal(routes(data, { published: [], redirects: [] }, 'R1', 'sample').toc.length, 57);
    assert.throws(() => graph(data, 'full'), /incomplete map/);
    data.works[0].storyIds.push('ST-058');
    assert.throws(() => graph(data, 'sample'), /storyIds/);
});

test('many-to-many reverse indexes depend only on Work and IDs', () => {
    const data = sample();
    data.works.reverse();
    const { worksByEntity, worksByStory } = graph(data, 'full');
    for (const id of ['ST-001', 'ST-002']) assert.deepEqual(worksByStory.get(id), ['W-001', 'W-002']);
    assert.deepEqual(worksByEntity.get('E-001'), ['W-001', 'W-002']);
    assert.equal(worksByEntity.has('E-002'), false);
});

test('independent facts per physical item, no inferred inventory', () => {
    const { data } = graph(sample(), 'full');
    const items = (id: string) => data.items.filter(i => i.ownerId === id);
    assert.deepEqual(items('W-002'), []);
    assert.deepEqual(items('W-001'), [
        { id: 'I-001', ownerId: 'W-001', price: { minor: 123, currency: 'RUB' }, availability: null },
        { id: 'I-002', ownerId: 'W-001', price: null, availability: 'available' },
    ]);
    assert.deepEqual(items('WS-001'), [{ id: 'I-003', ownerId: 'WS-001', price: null, availability: null }]);
    const price = { minor: 1, currency: 'EUR' };
    for (const state of ['unknown', 'stale', 'conflict'] as const) {
        const disputed = { state, value: price, evidence: 'SYNTHETIC' };
        assert.deepEqual(offer(disputed, { state: 'confirmed', value: 'sold' }), { price: null, availability: 'sold' });
        assert.deepEqual(offer({ state: 'confirmed', value: price }, { state }), { price, availability: null });
    }
});

test('R1.1 emits partial, revision-matched pairs only by owner ID', () => {
    const data = sample();
    data.texts.push(english('ST-001', 'oni'), english('P-001', 'home'), english('P-002', 'about'),
        english('P-003', 'contact'), english('W-001', 'oni'));
    const use = data.works[0].gallery[0];
    assert.ok('caption' in use && use.caption);
    use.alt.en = use.caption.en = 'Example';
    const r1 = routes(data, frozen, 'R1');
    assert.equal(r1.pair('ST-001'), undefined);
    assert.equal([...r1.pages.keys()].some(p => p.startsWith('/en/')), false);
    const result = routes(data, frozen, 'R1.1');
    assert.deepEqual(result.pair('ST-001'), { ru: '/ru/stories/moy-mir/', en: '/en/stories/oni/' });
    assert.equal(result.pair('ST-002'), undefined);
    assert.equal(result.pair('ST-012'), undefined);
    assert.deepEqual([...result.pages.keys()].filter(p => p.startsWith('/en/')).sort(),
        ['/en/', '/en/about/', '/en/contact/', '/en/stories/oni/', '/en/works/oni/']);
});

test('published slug changes require a direct 301, no chains, reuse or duplicate mappings', () => {
    const data = sample();
    const work = data.texts.find(t => t.ownerId === 'W-001')!;
    work.title = 'Переименование';
    assert.equal(routes(data, frozen, 'R1').href(work.ownerId, 'ru'), '/ru/works/alpha/');
    work.slug = 'delta';
    const move = { ownerId: work.ownerId, locale: 'ru', from: 'alpha', to: 'delta' };
    const migrate = (...redirects: typeof move[]) => routes(data, { ...frozen, redirects }, 'R1');
    assert.throws(() => migrate(), /301/);
    assert.throws(() => migrate({ ...move, to: 'beta' }), /301/);
    assert.throws(() => migrate(move, move), /duplicate/);
    assert.equal(migrate(move).href(work.ownerId, 'ru'), '/ru/works/delta/');
    data.texts.find(t => t.ownerId === 'W-002')!.slug = 'alpha';
    assert.throws(() => migrate(move), /collision/);
});

test('published EN cannot disappear or redirect outside the active release', () => {
    const data = sample();
    data.texts.push(english());
    const ownerId = 'ST-001';
    const locale = 'en';
    const previous = {
        published: [{ ownerId, locale, slug: 'first' }],
        redirects: [{ ownerId, locale, from: 'first', to: 'sample' }],
    };
    assert.throws(() => routes(data, previous, 'R1'), /unavailable/);
    assert.equal(routes(data, previous, 'R1.1').href(ownerId, 'en'), '/en/stories/sample/');
});

test('synthetic typed Markdown blocks, contextual reuse and video poster', async () => {
    const data = sample();
    await verifyAssets(data.media);
    data.media.push({ ...data.media[0], kind: 'video', id: 'M-002', path: 'demo.mp4',
        mime: 'video/mp4', durationSeconds: 0.5, posterFrame: 0, posterId: 'M-001' });
    data.texts[0].body = [{ markdown: '**Пример**' }, { kind: 'heading', text: 'Пример' },
        { kind: 'list', entries: ['Пример'] }, { kind: 'answer', question: 'А?', answer: 'Б' },
        { kind: 'illustration', use: { ...data.works[0].gallery[0], role: 'illustration' } }];
    graph(data, 'full');
    await assert.rejects(verifyAssets(data.media), /M-002.path/);
    data.media.pop();
    data.media[0].width++;
    await assert.rejects(verifyAssets(data.media), /M-001.metadata/);
    data.media[0].sha256 = '0'.repeat(64);
    await assert.rejects(verifyAssets(data.media), /M-001.sha256/);
    data.media[0].path = 'missing.png';
    await assert.rejects(verifyAssets(data.media), /M-001.path/);
});

const cases: [string, (d: Data) => unknown, RegExp][] = [
    ['duplicate ID', d => d.items.push(d.items[0]), /records.id/],
    ['anchor', d => d.stories[0].legacyAnchor = 'oni', /legacyAnchor/],
    ['order', d => d.stories[1].originalOrder = 1, /originalOrder/],
    ['mode', d => d.stories[0].publicationMode = 'collection', /publicationMode/],
    ['text pair', d => d.texts.push(d.texts[0]), /locale/],
    ['owner type', d => d.texts[0].ownerId = 'M-001', /ownerId/],
    ['orphan', d => d.texts[0].ownerId = 'W-999', /ownerId/],
    ['missing RU', d => d.texts.splice(0, 1, english()), /ru/],
    ['draft target', d => d.texts[0].status = 'draft', /status/],
    ['species type', d => d.entities[0].speciesId = 'E-001', /speciesId/],
    ['theme', d => d.stories[1].themeIds.push('T-999'), /themeIds/],
    ['entity', d => d.works[0].entityIds.push('E-999'), /entityIds/],
    ['story', d => d.works[0].storyIds = [], /storyIds/],
    ['duplicate link', d => d.works[0].storyIds.push('ST-001'), /storyIds/],
    ['item owner', d => d.items[0].ownerId = 'WS-002', /ownerId/],
    ['two owners', d => Object.assign(d.items[0], { workshopId: 'WS-001' }), /unrecognized/],
    ['workshop canon', d => Object.assign(d.workshops[0], { storyIds: [] }), /unrecognized/],
    ['private field', d => Object.assign(d.items[0].price!, { SYNTHETIC: 'SYNTHETIC' }), /unrecognized/],
    ['unknown root', d => Object.assign(d, { SYNTHETIC: true }), /unrecognized/],
    ['wrong type', d => Object.assign(d.items[0], { price: 'SYNTHETIC' }), /price/],
    ['source URL', d => d.media[0].sourceRef = 'https://SYNTHETIC.invalid', /sourceRef/],
    ['raw HTML', d => d.texts[0].body = [{ markdown: '<b>SYNTHETIC' }], /body/],
    ['MDX', d => d.texts[0].body = [{ markdown: '{SYNTHETIC}' }], /body/],
    ['unknown block', d => Object.assign(d.texts[0], { body: [{ kind: 'SYNTHETIC' }] }), /body/],
    ['zero', d => d.items[0].price!.minor = 0, /minor/],
    ['fraction', d => d.items[0].price!.minor = 1.5, /minor/],
    ['currency', d => d.items[0].price!.currency = 'ZZZ', /currency/],
    ['path', d => d.media[0].path = '../SYNTHETIC.png', /path/],
    ['checksum', d => d.media[0].sha256 = 'bad', /sha256/],
    ['mime', d => d.media[0].mime = 'image/jpeg', /mime/],
    ['poster', d => d.media.push({ ...d.media[0], id: 'M-002', kind: 'video', mime: 'video/mp4',
        path: 'test.mp4', durationSeconds: 1, posterFrame: 0, posterId: 'M-002' }), /posterId/],
    ['media', d => d.media.pop(), /mediaId/],
    ['unapproved', d => Object.assign(d.media[0], { status: 'review' }), /status/],
    ['order gap', d => d.works[0].gallery[0].order = 2, /order/],
    ['bad slug', d => d.texts[0].slug = 'Moy-Mir', /slug/],
    ['traversal', d => d.texts[0].slug = '../bad', /slug/],
    ['reserved', d => d.texts[0].slug = 'archive', /reserved/],
    ['collision', d => d.texts[0].slug = 'oni', /collision/],
    ['swapped sections', d => {
        d.pages[1].section = 'contact';
        d.pages[2].section = 'about';
        d.texts.find(t => t.ownerId === 'P-002')!.slug = 'contact';
        d.texts.find(t => t.ownerId === 'P-003')!.slug = 'about';
    }, /frozen/],
    ['fixed route', d => d.pages[0].section = 'contact', /section/],
    ['EN archive', d => d.texts.push(english('ST-002')), /collection/],
    ['EN draft', d => d.texts.push({ ...english(), status: 'draft' }), /status/],
    ['EN unapproved media labels', d => d.texts.push(english('W-001')), /missing EN/],
    ['EN review', d => d.texts.push({ ...english(), status: 'review' }), /status/],
    ['EN duplicate', d => d.texts.push(english(), english('ST-012')), /collision/],
    ['EN stale', d => { d.texts.push(english()); d.texts[0].sourceRevision++; }, /translationOf/],
    ['EN mismatch', d => d.texts.push({ ...english(), translationOf: english('ST-002').translationOf }), /translationOf/],
    ['EN visible title copy', d => d.texts.push({ ...english(), title: d.texts[0].title }), /copy/],
    ['EN prose copy with translated media', d => {
        const use = { ...d.works[0].gallery[0], role: 'illustration' as const };
        d.texts[0].body = [{ markdown: 'Пример' }, { kind: 'illustration', use }];
        const translated = structuredClone(d.texts[0].body);
        const block = translated[1];
        assert.ok('use' in block && 'caption' in block.use && block.use.caption);
        block.use.alt.en = block.use.caption.en = 'Example';
        d.texts.push({ ...english(), body: translated });
    }, /copy/],
    ['EN copy', d => d.texts.push({ ...english(), description: d.texts[0].description }), /copy/],
];
for (const [name, change, reason] of cases) {
    test('exit 1, redacted diagnostic: ' + name, () => {
        const data = sample();
        change(data);
        const log = failure(process.execPath, ['tests/reject.ts'], process.cwd(), JSON.stringify(data));
        assert.match(log, reason);
        assert.doesNotMatch(log, /SYNTHETIC/);
    });
}
