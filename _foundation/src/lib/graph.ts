import { baseline } from './baseline.ts';
import { dataset, type Text } from './schema.ts';

export function check(ok: unknown, field: string, reason: string): asserts ok {
    if (!ok) throw Error(field + ': ' + reason);
}
function unique(values: string[], field: string) {
    const seen = new Map<string, number>();
    values.forEach((value, position) => {
        const first = seen.get(value);
        check(first === undefined, field, 'duplicate at positions ' + first + ', ' + position);
        seen.set(value, position);
    });
}
function index<T extends { id: string }>(rows: T[]) {
    return new Map(rows.map(row => [row.id, row]));
}

export function textKey(id: string, locale: Text['locale']) {
    return id + '/' + locale;
}

function prose(text: Text) {
    return text.body?.flatMap(block => {
        if ('markdown' in block) return [block.markdown];
        switch (block.kind) {
            case 'list': return block.entries;
            case 'heading': return [block.text];
            case 'answer': return [block.question, block.answer];
            case 'illustration': return [];
        }
    }).join(' ').normalize().replace(/\s+/g, ' ');
}

function parse(input: unknown) {
    const parsed = dataset.safeParse(input);
    if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const [group, position] = issue.path;
        const row = (input as Record<string, Record<number, {id?: unknown, ownerId?: unknown}>>)
            ?.[String(group)]?.[Number(position)];
        const id = row?.id ?? row?.ownerId;
        const label = typeof id === 'string' && /^(ST|E|T|W|WS|P|M|I)-\d{3,6}$/.test(id) ? id + ' ' : '';
        throw Error(label + (issue.path.join('.') || 'dataset') + ': ' + issue.code);
    }
    return parsed.data;
}

export function graph(input: unknown, scope: 'sample' | 'full') {
    const data = parse(input);
    const { stories, works, entities, workshops, pages, themes, media, items } = data;
    const owners = [...stories, ...works, ...workshops, ...pages, ...themes] as const;
    unique([...owners, ...entities, ...media, ...items].map(row => row.id), 'records.id');
    unique(pages.map(p => p.section), 'pages.section');
    const texts = new Map<string, Text>();
    const byOwner = index<(typeof owners)[number]>([...owners]);
    for (const text of data.texts) {
        const key = textKey(text.ownerId, text.locale);
        check(byOwner.has(text.ownerId), key + '.ownerId', 'missing owner');
        check(!texts.has(key), key + '.locale', 'duplicate');
        check(text.status === 'published', key + '.status', 'not public');
        texts.set(key, text);
    }
    for (const { id } of owners) {
        const ru = texts.get(textKey(id, 'ru'));
        check(ru, id + '.ru', 'required');
        const en = texts.get(textKey(id, 'en'));
        if (en?.locale === 'en') {
            check(en.translationOf.ownerId === id && en.translationOf.sourceRevision === ru.sourceRevision,
                id + '.translationOf', 'wrong or stale original');
            const original = prose(ru);
            const translated = prose(en);
            check(en.title !== ru.title && en.description !== ru.description &&
                (!ru.body || (en.body && (!original || (translated && translated !== original)))),
                id + '.en', 'missing translation or copy');
        }
    }

    const byEntity = index(entities);
    const byStory = index(stories);
    const byTheme = index(themes);
    const byMedia = index(media);
    const cards = index([...works, ...workshops]);
    function references(ids: string[], targets: ReadonlyMap<string, unknown>, field: string) {
        unique(ids, field);
        check(ids.every(id => targets.has(id)), field, 'missing reference');
    }
    for (const story of stories) {
        const expected = baseline[story.originalOrder - 1];
        for (const key of ['id', 'legacyAnchor', 'publicationMode'] as const) {
            check(story[key] === expected[key], story.id + '.' + key, 'inconsistent with originalOrder or ADR');
        }
        references(story.themeIds, byTheme, story.id + '.themeIds');
        references(story.entityIds, byEntity, story.id + '.entityIds');
    }
    if (scope === 'full') {
        check(stories.length === baseline.length, 'stories', 'incomplete map');
        check(pages.length === 6, 'pages', 'incomplete sections');
    }
    for (const entity of entities) {
        if (entity.speciesId) check(entity.kind === 'character' && byEntity.get(entity.speciesId)?.kind === 'species',
            entity.id + '.speciesId', 'invalid species');
    }
    for (const item of items) check(cards.has(item.ownerId), item.id + '.ownerId', 'missing card');
    unique(media.map(m => m.path), 'media.path');
    for (const m of media) {
        if (m.kind === 'video') check(byMedia.get(m.posterId)?.kind === 'image', m.id + '.posterId', 'missing image');
        else check(m.mime === 'image/' + m.path.split('.').pop()?.replace(/^jpg$/, 'jpeg'),
            m.id + '.mime', 'extension mismatch');
    }
    function uses(id: string, list: typeof works[number]['gallery'], english: boolean) {
        references(list.map(u => u.mediaId), byMedia, id + '.mediaId');
        list.forEach((u, i) => {
            check(u.order === i + 1, id + '.order', 'non-contiguous media');
            check(u.role !== 'decorative' || byMedia.get(u.mediaId)?.kind === 'image', id, 'decorative video');
            check(!english || u.role === 'decorative' || (u.alt.en && (!u.caption || u.caption.en)), id + '.alt/caption', 'missing EN');
        });
    }
    for (const card of cards.values()) {
        check(card.gallery.every(u => u.role !== 'illustration'), card.id + '.gallery', 'invalid role');
        uses(card.id, card.gallery, texts.has(textKey(card.id, 'en')));
    }
    for (const text of texts.values()) {
        const illustrations = text.body?.flatMap(b => 'kind' in b && b.kind === 'illustration' ? [b.use] : []) ?? [];
        check(illustrations.every(u => u.role === 'illustration' || u.role === 'decorative'), text.ownerId + '.body', 'invalid role');
        uses(text.ownerId, illustrations, text.locale === 'en');
    }
    const worksByStory = new Map<string, string[]>();
    const worksByEntity = new Map<string, string[]>();
    function link(ids: string[], reverse: Map<string, string[]>, work: string) {
        for (const id of ids) reverse.set(id, [...(reverse.get(id) ?? []), work]);
    }
    for (const work of works.toSorted((a, b) => a.id < b.id ? -1 : 1)) {
        references(work.storyIds, byStory, work.id + '.storyIds');
        references(work.entityIds, byEntity, work.id + '.entityIds');
        link(work.storyIds, worksByStory, work.id);
        link(work.entityIds, worksByEntity, work.id);
    }
    return { data, texts, byOwner, worksByStory, worksByEntity };
}
