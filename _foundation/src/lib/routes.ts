import { graph, check, textKey } from './graph.ts';
import { history, type Story, type Text } from './schema.ts';

type Locale = Text['locale'];
export function storyHref(owner: Pick<Story, 'publicationMode' | 'legacyAnchor'>) {
    return '/ru/stories/' + (owner.publicationMode === 'page' ? owner.legacyAnchor + '/' : 'archive/#' + owner.legacyAnchor);
}

const reserved = new Set(['archive', 'world', 'works', 'workshop', 'stories', 'about', 'contact', 'index', 'ru', 'en']);
export function routes(input: unknown, previous: unknown, release: 'R1' | 'R1.1', scope: 'full' | 'sample' = 'full') {
    const { texts, byOwner, data, worksByEntity, worksByStory } = graph(input, scope);
    const ledger = history.safeParse(previous);
    check(ledger.success, 'history', 'invalid contract');
    const claims = new Set<string>();
    const paths = new Map<string, string>();
    function claim(key: string, name: string) {
        check(!claims.has(name), key + '.slug', 'collision');
        claims.add(name);
    }
    function address(id: string, locale: Locale, slug: string) {
        const key = textKey(id, locale);
        const owner = byOwner.get(id);
        check(owner, key + '.ownerId', 'missing');
        if ('section' in owner) {
            check(slug === owner.section, key + '.slug', 'fixed section');
            check(locale === 'ru' || ['home', 'about', 'contact'].includes(owner.section), key, 'unsupported EN section');
            if (owner.section === 'home') return locale === 'ru' ? '/' : '/en/';
            return '/' + locale + '/' + owner.section + '/';
        }
        check(!reserved.has(slug), key + '.slug', 'reserved');
        if ('publicationMode' in owner) {
            claim(key, locale + '/stories/' + slug);
            if (locale === 'en') {
                check(owner.publicationMode === 'page', key, 'no EN collection');
                return '/en/stories/' + slug + '/';
            }
            return storyHref(owner);
        }
        if ('storyIds' in owner) {
            claim(key, locale + '/works/' + slug);
            return '/' + locale + '/works/' + slug + '/';
        }
        check(locale === 'ru', key, 'unsupported EN section');
        claim(key, ('category' in owner ? 'workshop/' : 'themes/') + slug);
    }

    for (const [key, text] of texts) {
        const path = address(text.ownerId, text.locale, text.slug);
        if (path && (text.locale === 'ru' || release === 'R1.1')) paths.set(key, path);
    }
    const pending = new Set(ledger.data.redirects);
    for (const old of ledger.data.published) {
        const key = textKey(old.ownerId, old.locale);
        const now = texts.get(key);
        check(now, key + '.slug', 'published owner missing');
        check(old.locale !== 'en' || paths.has(key), key + '.slug', 'published target unavailable');
        claim(key, 'published/' + key + '/' + old.slug);
        if (old.slug === now.slug) continue;
        const redirect = [...pending].find(r => r.ownerId === old.ownerId && r.locale === old.locale &&
            r.from === old.slug && r.to === now.slug);
        check(redirect && (old.ownerId.startsWith('W-') || (old.ownerId.startsWith('ST-') && old.locale === 'en')),
            key + '.slug', 'frozen or missing direct 301');
        address(old.ownerId, old.locale, old.slug);
        pending.delete(redirect);
    }
    check(!pending.size, 'redirects', 'unused or duplicate 301');

    const href = (id: string, locale: Locale) => paths.get(textKey(id, locale));
    function pair(id: string) {
        const ru = href(id, 'ru');
        const en = href(id, 'en');
        return ru && en ? { ru, en } : undefined;
    }
    const toc = data.stories.toSorted((a, b) => a.originalOrder - b.originalOrder).map(s => ({
        id: s.legacyAnchor, label: texts.get(textKey(s.id, 'ru'))!.menuLabel, href: href(s.id, 'ru')!,
    }));
    const pages = new Map<string, { title: string, articles: { id: string, label: string }[] }>();
    for (const [key, path] of [...paths].sort()) {
        const [url, fragment] = path.split('#');
        if (!fragment) {
            check(!pages.has(url), key, 'duplicate URL');
            pages.set(url, { title: texts.get(key)!.title, articles: [] });
        } else {
            if (!pages.has(url)) pages.set(url, { title: 'Сборник', articles: [] });
            pages.get(url)!.articles.push({ id: fragment, label: texts.get(key)!.title });
        }
    }
    return { toc, pages, href, pair, worksByEntity, worksByStory };
}
