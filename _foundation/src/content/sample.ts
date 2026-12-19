import { baseline } from '../lib/baseline.ts';
import type { Data, Text } from '../lib/schema.ts';

function ru(ownerId: string, slug: string, title = 'Пример ' + ownerId): Text {
    return { ownerId, locale: 'ru', slug, title, menuLabel: title, description: title,
        status: 'published', sourceRevision: 1 };
}
const gallery = [{ mediaId: 'M-001', order: 1, role: 'cover' as const,
    alt: { ru: 'Прямоугольник' }, caption: { ru: 'Пример' } }];
const pages: Data['pages'] = [
    { id: 'P-001', section: 'home' }, { id: 'P-002', section: 'about' },
    { id: 'P-003', section: 'contact' }, { id: 'P-004', section: 'world' },
    { id: 'P-005', section: 'works' }, { id: 'P-006', section: 'workshop' },
];
export const frozen = {
    published: [
        { ownerId: 'P-001', locale: 'ru', slug: 'home' },
        { ownerId: 'P-002', locale: 'ru', slug: 'about' },
        { ownerId: 'P-003', locale: 'ru', slug: 'contact' },
        { ownerId: 'P-004', locale: 'ru', slug: 'world' },
        { ownerId: 'P-005', locale: 'ru', slug: 'works' },
        { ownerId: 'P-006', locale: 'ru', slug: 'workshop' },
        { ownerId: 'WS-001', locale: 'ru', slug: 'gamma' },
        { ownerId: 'T-001', locale: 'ru', slug: 'test' },
        ...baseline.map(s => ({ ownerId: s.id, locale: 'ru', slug: s.legacyAnchor })),
        { ownerId: 'W-001', locale: 'ru', slug: 'alpha' },
        { ownerId: 'W-002', locale: 'ru', slug: 'beta' },
    ],
    redirects: [],
};
export function sample(): Data {
    return {
        pages: structuredClone(pages),
        stories: baseline.map(s => ({ ...s, sourceRef: 'REF-TEST0001', themeIds: ['T-001'], entityIds: ['E-001'] })),
        texts: [
            ...baseline.map(s => ru(s.id, s.legacyAnchor)),
            ...pages.map(p => ru(p.id, p.section, p.section === 'home' ? 'Статическая проверка' : undefined)),
            ru('W-001', 'alpha'), ru('W-002', 'beta'), ru('WS-001', 'gamma'), ru('T-001', 'test'),
        ],
        themes: [{ id: 'T-001' }],
        entities: [
            { id: 'E-001', kind: 'character', names: { ru: 'Пример' }, variants: [], speciesId: 'E-002' },
            { id: 'E-002', kind: 'species', names: { ru: 'Пример' }, variants: [] },
        ],
        works: ['W-001', 'W-002'].map(id => ({ id, entityIds: ['E-001'], storyIds: ['ST-001', 'ST-002'],
            gallery: structuredClone(gallery), materials: ['Бумага'], dimensions: null })),
        workshops: [{ id: 'WS-001', category: 'example', gallery: structuredClone(gallery) }],
        items: [
            { id: 'I-001', ownerId: 'W-001', price: { minor: 123, currency: 'RUB' }, availability: null },
            { id: 'I-002', ownerId: 'W-001', price: null, availability: 'available' },
            { id: 'I-003', ownerId: 'WS-001', price: null, availability: null },
        ],
        media: [{ id: 'M-001', kind: 'image', path: 'sample.png', sourceRef: 'REF-TEST0002',
            mime: 'image/png', status: 'approved', width: 32, height: 16,
            sha256: '670610bce1ce943c6b6736d549c1d08a7c2aa31e5613de792cd3d0cbff480dd2' }],
    };
}
