import { catalog } from './catalog.ts';
import type { Entry } from '../tools/model.ts';
import type { View } from '../tools/check-media.ts';

export function example(entries: Entry[], image: View) {
    const photos = Array.from({ length: 11 }, (_, i) => ({
        id: 'M-' + (201 + i),
        ownerId: i < 5 ? 'W-00' + (i + 1) : 'WS-00' + (i - 4),
        files: image.files,
        alt: 'Пример изображения ' + (i + 1),
        role: 'cover' as const,
        kind: 'image' as const,
        status: 'approved' as const,
        transform: true as const,
        sourceRef: 'REF-SAMPLE' + (201 + i),
        path: 'sample' + i + '.png',
        width: 32,
        height: 16,
        mime: 'image/png' as const,
        sha256: 'a'.repeat(64),
    }));
    const cards = photos.map((p) => ({
        id: p.ownerId,
        gallery: [{ mediaId: p.id, alt: { ru: p.alt }, order: 1, role: p.role }],
    }));
    const value = {
        works: cards
            .slice(0, 5)
            .map((c, i) => ({
                ...c,
                storyIds: [entries[i].id],
                entityIds: [],
                materials: ['Бумага'],
                dimensions: null,
            })),
        workshops: cards.slice(5).map((c) => ({ ...c, category: 'example', categoryLabel: 'Пример' })),
        texts: cards.map((c) => ({
            ownerId: c.id,
            slug: c.id.toLowerCase(),
            title: 'Пример ' + c.id,
            menuLabel: c.id,
            description: 'Описание ' + c.id,
            locale: 'ru',
            status: 'published',
            sourceRevision: 1,
        })),
        contact: {
            url: 'https://example.invalid/dialog',
            label: 'Пример обращения',
            instruction: 'Укажите название.',
        },
        entities: [],
        items: [{ id: 'I-001', ownerId: 'W-001', price: null, availability: null }],
        history: { published: [], redirects: [] },
    };
    return { value, photos, build: () => catalog(entries, value, photos, 'https://example.invalid/dialog') };
}
