import { z } from 'zod';
import { dataset, history, type Data } from '../src/lib/schema.ts';
import { check } from '../src/lib/graph.ts';
import { routes } from '../src/lib/routes.ts';
import type { Entry } from '../tools/model.ts';
import type { Gallery } from '../tools/gallery.ts';

const line = z.string().trim().min(1);
const input = dataset.pick({ works: true, workshops: true, entities: true, items: true, texts: true }).extend({
    history,
    contact: z.strictObject({ url: line, label: line, instruction: line }),
});
type Photo = Omit<Gallery[number], 'source' | 'maxRms'>;
const sections = ['home', 'about', 'contact', 'world', 'works', 'workshop'] as const;
const pages = sections.map((section, i) => ({ section, id: 'P-00' + (i + 1) }));
function ru(ownerId: string, slug: string, title: string, menuLabel = title) {
    return {
        ownerId,
        slug,
        title,
        menuLabel,
        locale: 'ru' as const,
        status: 'published' as const,
        sourceRevision: 1,
        description: title,
    };
}

export function catalog(entries: Entry[], value: unknown, photos: Photo[], destination: string) {
    const parsed = input.safeParse(value);
    if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const [key, i] = issue.path;
        const row = (value as Record<string, { id?: string; ownerId?: string }[]>)?.[String(key)]?.[Number(i)];
        const id = row?.id ?? row?.ownerId;
        throw Error(
            (id && /^(WS?|I|E)-\d+$/.test(id) ? id : 'catalog') + ' ' + issue.path.join('.') + ' ' + issue.code,
        );
    }
    const { works, workshops, items, entities, texts, contact, history } = parsed.data;
    check(
        contact.url === destination &&
            (destination === 'https://example.invalid/dialog' ||
                /^https:\/\/vk\.me\/[a-zA-Z0-9_]+$/.test(destination)),
        'contact',
        'unverified destination',
    );
    check(
        new Set(texts.map((t) => t.title.normalize().toLowerCase())).size === texts.length,
        'catalog',
        'ambiguous titles',
    );
    check(
        texts.every((t) => t.slug !== 'main'),
        'catalog',
        'reserved fragment',
    );
    check(works.length === 5 && workshops.length >= 6 && workshops.length <= 8, 'catalog', 'unexpected selection');
    check(
        texts.every((t) => t.locale === 'ru' && t.ownerId.startsWith('W') && !t.body),
        'catalog',
        'card text required',
    );
    check(
        workshops.every((w) => w.categoryLabel),
        'workshop',
        'missing category label',
    );
    const data: Data = {
        works,
        workshops,
        items,
        entities,
        pages,
        themes: [],
        stories: entries.map(({ id, sourceRef, legacyAnchor, originalOrder, publicationMode }) => ({
            id,
            sourceRef,
            legacyAnchor,
            originalOrder,
            publicationMode,
            themeIds: [],
            entityIds: [],
        })),
        texts: [
            ...texts,
            ...entries.map((e) => ru(e.id, e.legacyAnchor, e.title, e.menuLabel)),
            ...pages.map((p) => ru(p.id, p.section, p.section)),
        ],
        media: photos.map(({ id, sourceRef, kind, path, sha256, width, height, mime, status }) => ({
            id,
            sourceRef,
            kind,
            path,
            sha256,
            width,
            height,
            mime,
            status,
        })),
    };
    const map = routes(data, history, 'R1');
    const used = new Set<string>();
    function card(c: Data['works'][number] | Data['workshops'][number]) {
        const { title, description, slug } = texts.find((t) => t.ownerId === c.id)!;
        const gallery = c.gallery.map((u, i) => {
            const p = photos.find((p) => p.id === u.mediaId)!;
            check(
                p.ownerId === c.id && u.role === p.role && u.role === (i ? 'detail' : 'cover') && u.alt.ru === p.alt,
                c.id,
                'incorrect photo use',
            );
            used.add(p.id);
            return { id: p.id, files: p.files, ru: u.alt.ru, caption: u.caption?.ru };
        });
        const stories =
            'storyIds' in c
                ? c.storyIds.map((id) => ({
                      id,
                      title: entries.find((e) => e.id === id)!.title,
                      href: map.href(id, 'ru')!,
                  }))
                : [];
        const href = map.href(c.id, 'ru') ?? '/ru/workshop/#' + slug;
        const d = c.dimensions;
        return {
            id: c.id,
            title,
            description,
            href,
            slug,
            gallery,
            stories,
            category: 'categoryLabel' in c ? c.categoryLabel : undefined,
            materials: c.materials?.join(', '),
            technique: c.technique,
            size:
                d &&
                [d.width, d.height].map((n) => n.toLocaleString('ru-RU')).join(' × ') +
                    ' ' +
                    { mm: 'мм', cm: 'см', m: 'м' }[d.unit],
            instances: items.filter((item) => item.ownerId === c.id).map((item) => item.id),
        };
    }
    const world = works.map(card),
        studio = workshops.map(card);
    check(used.size === photos.length, 'gallery', 'unused photo');
    return {
        world,
        studio,
        contact,
        byStory: map.worksByStory,
        urls: ['/ru/works/', ...world.map((w) => w.href), '/ru/workshop/', '/ru/contact/'],
    };
}
export type Catalog = ReturnType<typeof catalog>;
