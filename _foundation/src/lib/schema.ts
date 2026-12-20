import { z } from 'zod';

const object = z.strictObject;
const positive = z.int().positive();
const line = z.string().regex(/^[^<>{}\r\n]+$/).refine(s => s.trim() === s && /[\p{L}\p{N}]/u.test(s));
const localized = object({ ru: line, en: line.optional() });
const slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);
const sourceRef = z.string().regex(/^REF-[A-Z0-9]{8,32}$/);
const id = (prefix: string) => z.string().regex(new RegExp('^' + prefix + '-(?!000$)([0-9]{3}|[1-9][0-9]{3,})$'));
const storyId = z.string().regex(/^ST-0(0[1-9]|[1-4][0-9]|5[0-8])$/);
const entityId = id('E');
const themeId = id('T');
const workId = id('W');
const workshopId = id('WS');
const mediaId = id('M');
const pageId = id('P');
const ownerId = z.union([storyId, workId, workshopId, pageId, themeId]);
const locale = z.enum(['ru', 'en']);
export const use = z.discriminatedUnion('role', [object({
    mediaId, role: z.enum(['cover', 'detail', 'illustration']), order: positive,
    alt: localized, caption: localized.optional(),
}), object({
    mediaId, role: z.literal('decorative'), order: positive, reason: line,
    alt: object({ ru: z.literal(''), en: z.literal('').optional() }),
})]);
const block = z.discriminatedUnion('kind', [
    object({ kind: z.literal('list'), entries: z.array(line).min(1) }),
    object({ kind: z.literal('heading'), text: line }),
    object({ kind: z.literal('illustration'), use }),
    object({ kind: z.literal('answer'), question: line, answer: line }),
]);
const fields = {
    ownerId, slug, title: line, menuLabel: line, description: line,
    status: z.enum(['draft', 'review', 'approved', 'published']),
    sourceRevision: positive,
    body: z.array(z.union([object({ markdown: line }), block])).min(1).optional(),
};
const text = z.discriminatedUnion('locale', [
    object({ ...fields, locale: z.literal('ru') }),
    object({ ...fields, locale: z.literal('en'),
        translationOf: object({ ownerId, locale: z.literal('ru'), sourceRevision: positive }) }),
]);
const story = object({
    id: storyId, legacyAnchor: slug, originalOrder: positive.max(58), sourceRef,
    themeIds: z.array(themeId), entityIds: z.array(entityId),
    publicationMode: z.enum(['page', 'collection']),
});
const entity = object({
    id: entityId, kind: z.enum(['character', 'species']), speciesId: entityId.optional(),
    names: localized, variants: z.array(localized),
});
const gallery = z.array(use).min(1);
const work = object({
    id: workId, entityIds: z.array(entityId), storyIds: z.array(storyId).min(1),
    gallery, materials: z.array(line).min(1).nullable(), technique: line.optional(),
    dimensions: object({ width: z.number().positive(), height: z.number().positive(),
        unit: z.enum(['mm', 'cm', 'm']) }).nullable(),
});
const workshop = object({ id: workshopId, category: slug, categoryLabel: line.optional(), gallery,
    materials: work.shape.materials.optional(), dimensions: work.shape.dimensions.optional(),
    technique: line.optional() });
const currencies = new Set<string>(Intl.supportedValuesOf('currency'));
const price = object({ minor: positive, currency: z.string().refine(code => currencies.has(code)) });
const availability = z.enum(['available', 'sold']);
export const item = object({
    id: id('I'), ownerId: z.union([workId, workshopId]),
    price: price.nullable(), availability: availability.nullable(),
});

// Only the result may enter a public dataset. No evidence or dates cross this boundary.
type Check<T> = { state: 'confirmed', value: T } | { state: 'unknown' | 'stale' | 'conflict' };
export function offer(cost: Check<z.infer<typeof price>>, stock: Check<z.infer<typeof availability>>) {
    return {
        price: cost.state === 'confirmed' ? price.parse(cost.value) : null,
        availability: stock.state === 'confirmed' ? availability.parse(stock.value) : null,
    };
}

const asset = {
    id: mediaId, sourceRef, sha256: z.string().regex(/^[0-9a-f]{64}$/),
    width: positive, height: positive, status: z.literal('approved'),
};
const media = z.discriminatedUnion('kind', [
    object({ ...asset, kind: z.literal('image'), mime: z.enum(['image/png', 'image/jpeg', 'image/webp']),
        path: z.string().regex(/^(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(png|jpe?g|webp)$/) }),
    object({ ...asset, kind: z.literal('video'), mime: z.literal('video/mp4'),
        path: z.string().regex(/^(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.mp4$/),
        durationSeconds: z.number().positive(), posterId: mediaId, posterFrame: z.int().nonnegative() }),
]);
export const dataset = object({
    stories: z.array(story), texts: z.array(text), entities: z.array(entity),
    works: z.array(work), items: z.array(item), workshops: z.array(workshop),
    media: z.array(media), themes: z.array(object({ id: themeId })),
    pages: z.array(object({ id: pageId, section: z.enum(['home', 'about', 'contact', 'world', 'works', 'workshop']) })),
});
export const history = object({
    published: z.array(object({ ownerId, locale, slug })),
    redirects: z.array(object({ ownerId, locale, from: slug, to: slug })),
});
export type Data = z.infer<typeof dataset>;
export type Text = z.infer<typeof text>;
export type Story = z.infer<typeof story>;
