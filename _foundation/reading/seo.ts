import { z } from 'zod';
import { read } from '../tools/corpus.ts';
import { storyHref } from '../src/lib/routes.ts';
import type { Book } from './data.ts';
import { origin } from './origin.ts';

const text = z.string().trim().min(1);
const input = z.strictObject({
    status: z.literal('approved'),
    verification: z.string().regex(/^[a-z0-9]+$/i),
    pages: z.record(z.string(), z.strictObject({ title: text, description: text, image: text })),
});

export function registry(data: Book, base: string = origin) {
    z.literal(origin).parse(base);
    const stories = data.entries.map((e) => storyHref(e).split('#')[0]);
    const paths = ['/', '/ru/world/', '/ru/about/', ...new Set(stories), ...(data.collection?.urls ?? [])];
    if (
        new Set(paths).size !== paths.length ||
        paths.length !== (data.collection ? 20 : 12) ||
        paths.some((p) => !/^\/(?:ru\/(?:[a-z0-9-]+\/)+)?$/.test(p))
    )
        throw Error('Invalid RU routes');
    return paths.map((path) => ({ path, canonical: base + path }));
}

export function metadata(data: Book, raw?: unknown) {
    const routes = registry(data);
    const sample = Object.fromEntries(
        routes.map(({ path }, i) => [
            path,
            {
                title: 'Пример страницы ' + i,
                description: 'Тестовое описание страницы ' + i,
                image: data.copy.cover,
            },
        ]),
    );
    const { verification, pages } = input.parse(
        raw === undefined
            ? process.env.LEV_PRIVATE
                ? JSON.parse(read('../seo.json'))
                : { status: 'approved', verification: 'example', pages: sample }
            : raw,
    );
    const cards = [...(data.collection?.world ?? []), ...(data.collection?.studio ?? [])];
    if (
        Object.keys(pages).length !== routes.length ||
        (['title', 'description'] as const).some(
            (key) => new Set(Object.values(pages).map((p) => p[key])).size !== routes.length,
        )
    )
        throw Error('Incomplete or duplicate metadata');
    return routes.map(({ path, canonical }) => {
        const page = pages[path];
        const media = [...data.prepared.values(), ...cards.flatMap((c) => c.gallery)].find(
            (m) => m.id === page.image,
        );
        const file = media?.files.at(-1);
        if (!file || !['image/png', 'image/jpeg'].includes(file.mime)) throw Error('Invalid OG media');
        return {
            path,
            canonical,
            title: page.title,
            description: page.description,
            verification: path === '/' ? verification : undefined,
            og: {
                title: page.title,
                description: page.description,
                url: canonical,
                type: path.startsWith('/ru/stories/') && path !== '/ru/stories/archive/' ? 'article' : 'website',
                image: origin + '/' + file.path,
                'image:type': file.mime,
                'image:width': file.width,
                'image:height': file.height,
            },
        };
    });
}
export type Metadata = ReturnType<typeof metadata>[number];

type Translation = { id: string; locale: 'ru' | 'en'; path: string; published: boolean; status: number };
export function alternates(self: Translation, records: Translation[]) {
    const pair = records.filter(
        (r) =>
            r.id === self.id &&
            r.published &&
            r.status === 200 &&
            /^\/(ru|en)\/stories\/[a-z0-9-]+\/$/.test(r.path) &&
            r.path.startsWith('/' + r.locale + '/') &&
            !r.path.endsWith('/archive/'),
    );
    if (
        pair.length !== 2 ||
        pair[0].locale === pair[1].locale ||
        !self.published ||
        self.status !== 200 ||
        !pair.some((r) => r.path === self.path && r.locale === self.locale)
    )
        return [];
    return pair.map((r) => ({ hreflang: r.locale, href: origin + r.path }));
}

export function sitemap(data: Book) {
    // The route grammar excludes XML delimiters.
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
        registry(data)
            .map((r) => '<url><loc>' + r.canonical + '</loc></url>')
            .join('\n') +
        '\n</urlset>\n'
    );
}
export const robots = 'User-agent: *\nAllow: /\nSitemap: ' + origin + '/sitemap.xml\n';
