import assert from 'node:assert/strict';
import { parse, serializeOuter, type DefaultTreeAdapterMap } from 'parse5';
import type { Book } from '../reading/data.ts';
import type { View } from './check-media.ts';
import { select } from './journal.ts';
import { baseline } from '../src/lib/baseline.ts';

type Element = DefaultTreeAdapterMap['element'];
type Node = DefaultTreeAdapterMap['node'];
const attr = (el: Element, key: string) => el.attrs.find((a) => a.name === key)?.value;
const content = (n: Node): string =>
    'value' in n ? n.value : 'childNodes' in n ? n.childNodes.map(content).join('') : '';
function walk(n: Node): Element[] {
    if (!('childNodes' in n)) return [];
    return [...('tagName' in n ? [n] : []), ...n.childNodes.flatMap(walk)];
}
const archive = '/ru/stories/archive/';
export const routes = baseline.map((s, i) => ({
    ...s,
    href:
        '/ru/stories/' +
        ([1, 12, 28, 33, 50, 56, 57, 58].includes(i + 1) ? s.legacyAnchor + '/' : 'archive/#' + s.legacyAnchor),
}));
export const urls = [...new Set(['/', '/ru/world/', '/ru/about/', ...routes.map((r) => r.href.split('#')[0])])];
export const pathOf = (url: string) => url.slice(1) + 'index.html';

function checkCover(
    picture: Element,
    view: View,
    first = true,
    sizes = '(max-width: 740px) min(76vw, 350px), min(39vw, 510px)',
) {
    const fallback = view.files.at(-1)!;
    const srcset = (format: string) =>
        view.files
            .filter((f) => f.format === format)
            .map((f) => '/' + f.path + ' ' + f.width + 'w')
            .join(', ');
    const attrs = (e: Element) => Object.fromEntries(e.attrs.map((a) => [a.name, a.value]));
    assert.deepEqual(
        select(picture, 'source').map(attrs),
        ['avif', 'webp'].map((f) => ({ type: 'image/' + f, srcset: srcset(f), sizes })),
    );
    assert.deepEqual(select(picture, 'img').map(attrs), [
        {
            src: '/' + fallback.path,
            srcset: srcset(fallback.format),
            sizes,
            alt: view.ru,
            'data-media': view.id,
            width: String(fallback.width),
            height: String(fallback.height),
            style: 'max-width:100%;height:auto',
            loading: first ? 'eager' : 'lazy',
            ...(first ? { fetchpriority: 'high' } : {}),
        },
    ]);
}

export function checkPages(
    pages: Map<string, string>,
    { copy, prepared, collection }: Pick<Book, 'copy' | 'prepared' | 'collection'>,
) {
    assert.deepEqual([...pages.keys()].sort(), [...urls, ...(collection?.urls ?? [])].sort());
    const ids = new Map<string, Set<string>>();
    const links: [string, string][] = [];
    const results = new Map<string, Element[]>();
    for (const [url, html] of pages) {
        const doc = parse(html, {
            onParseError: (e) => {
                throw Error(e.code);
            },
        });
        const all = walk(doc);
        const names = all.map((el) => attr(el, 'id')).filter((id): id is string => id !== undefined);
        assert.equal(new Set(names).size, names.length);
        ids.set(url, new Set(names));
        assert.equal(attr(select(doc, 'html')[0], 'lang'), 'ru');
        for (const name of ['main', 'title', 'header', 'footer', 'h1']) assert.equal(select(doc, name).length, 1);
        assert(content(select(doc, 'title')[0]).trim());
        assert(
            !all.some(
                (e) =>
                    ['script', 'iframe', 'object', 'base', 'template'].includes(e.tagName) ||
                    e.attrs.some((a) => /^on|^hidden$/.test(a.name)),
            ),
        );
        const anchors = select(doc, 'a');
        assert.equal(attr(anchors[0], 'href'), '#main');
        for (const a of anchors) {
            const href = attr(a, 'href');
            assert(href && content(a).trim());
            if (collection && href === collection.contact.url) {
                assert.equal(attr(a, 'rel'), 'noreferrer noopener');
                continue;
            }
            const [path, hash] = href.split('#');
            links.push([path || url, hash]);
        }
        for (const img of select(doc, 'img')) {
            assert(attr(img, 'alt')?.trim() && attr(img, 'width') && attr(img, 'height'));
            assert.equal(img.parentNode?.nodeName, 'picture');
        }
        const articles = select(doc, 'article');
        const expected = routes.filter((r) => r.href.split('#')[0] === url);
        assert.deepEqual(
            articles.map((a) => attr(a, 'id')),
            expected.map((e) => e.legacyAnchor),
        );
        for (const rel of ['prev', 'next']) {
            const targets = expected
                .filter((_, i) => !(url === archive && rel === 'prev' && i > 0))
                .map((e) => routes[e.originalOrder + (rel === 'prev' ? -2 : 0)]?.href)
                .filter((href): href is string => Boolean(href) && (url !== archive || href.split('#')[0] !== url));
            assert.deepEqual(
                anchors.filter((a) => attr(a, 'rel') === rel).map((a) => attr(a, 'href')),
                targets,
            );
        }
        if (url === '/') {
            const toc = anchors.filter((a) => attr(a, 'id'));
            assert.deepEqual(
                toc.map((a) => [attr(a, 'id'), attr(a, 'href')]),
                routes.map((r) => [r.legacyAnchor, r.href]),
            );
            assert(toc.every((a) => !select(doc, 'details').some((d) => select(d, 'a').includes(a))));
            results.set(url, toc);
        } else if (expected.length) {
            if (url === archive)
                assert.deepEqual(
                    select(select(doc, 'details')[0], 'a').map((a) => attr(a, 'href')),
                    expected.map((e) => '#' + e.legacyAnchor),
                );
            results.set(url, articles);
        }
        if (collection) {
            const cards =
                url === '/ru/works/'
                    ? collection.world
                    : url === '/ru/workshop/'
                      ? collection.studio
                      : collection.world.filter((c) => c.href === url);
            const index = url === '/ru/works/';
            const nodes = all.filter((n) => attr(n, 'data-card'));
            assert.deepEqual(
                nodes.map((n) => attr(n, 'data-card')),
                cards.map((c) => c.id),
            );
            assert.equal(
                anchors.filter((a) => attr(a, 'href') === collection.contact.url).length,
                index ? 0 : url === '/ru/contact/' ? 1 : cards.length,
            );
            for (const [i, c] of cards.entries()) {
                const node = nodes[i];
                assert(content(node).includes(c.title));
                assert.deepEqual(
                    select(node, 'a').map((a) => attr(a, 'href')),
                    index ? [c.href] : [...c.stories.map((s) => s.href), collection.contact.url],
                );
                const photos = index ? c.gallery.slice(0, 1) : c.gallery;
                const sizes =
                    c.href === url
                        ? '(max-width: 740px) 90vw, min(44vw, 580px)'
                        : '(max-width: 620px) 90vw, (max-width: 960px) 42vw, min(28vw, 378px)';
                const pictures = select(node, 'picture');
                assert.equal(pictures.length, photos.length);
                photos.forEach((p, j) => checkCover(pictures[j], p, !i && !j, sizes));
            }
            for (const e of expected) {
                const related = all.filter((n) => attr(n, 'data-story') === e.id);
                assert.deepEqual(
                    related.flatMap((n) => select(n, 'a').map((a) => attr(a, 'href'))).sort(),
                    collection.world
                        .filter((c) => c.stories.some((s) => s.href === e.href))
                        .map((c) => c.href)
                        .sort(),
                );
            }
            if (collection.urls.includes(url)) {
                assert.equal(
                    select(doc, 'img').length,
                    cards.reduce((n, c) => n + (index ? 1 : c.gallery.length), 0),
                );
                continue;
            }
        }
        const actual = new Set(articles.flatMap(walk));
        for (const el of all) {
            if (['p', 'ul', 'i', 'figure', 'picture', 'video'].includes(el.tagName) && expected.length)
                assert(actual.has(el));
            if (
                !actual.has(el) &&
                !['a', 'title', 'style', 'small', 'h1', 'h2', 'summary', 'p', 'b'].includes(el.tagName) &&
                attr(el, 'class') !== 'line'
            ) {
                assert(!el.childNodes.some((n) => 'value' in n && n.value.trim()), 'Unexpected text outside article');
            }
        }
        if (!expected.length) {
            const start = copy.start.map((id) => routes.find((r) => r.id === id)!.href);
            const about = url === '/ru/about/';
            const cta = anchors.filter((a) => attr(a, 'class') === 'start');
            assert.deepEqual(
                cta.map((a) => attr(a, 'href')),
                [start[0]],
            );
            if (!about) {
                const route = all.find((e) => attr(e, 'class') === 'route')!;
                assert.deepEqual(
                    select(route, 'a').map((a) => attr(a, 'href')),
                    start,
                );
            } else assert.equal(content(select(doc, 'h2')[0]), copy.author);
            if (url === '/') {
                checkCover(select(doc, 'picture')[0], prepared.get(copy.cover)!);
                assert.equal(content(select(doc, 'h1')[0]), copy.name);
            }
            assert.equal(content(select(doc, 'p')[0]), url === '/' ? copy.intro : about ? copy.about : copy.world);
            assert.equal(select(doc, 'p').length, 1);
            assert.equal(select(doc, 'picture').length, Number(url === '/'));
            assert.equal(select(doc, 'video').length, 0);
        }
    }
    for (const [url, hash] of links) assert(ids.has(url) && (!hash || ids.get(url)!.has(hash)), 'Broken link');
    return results;
}

// Adapt only verified layout differences. All literary nodes go to LEV-06 intact.
export function proofBody(url: string, nodes: Element[]) {
    const html = nodes
        .map((el, i) => {
            if (url === '/') {
                const [number] = select(el, 'small');
                assert.equal(content(number), String(i + 1).padStart(2, '0'));
                assert.deepEqual(
                    el.childNodes.map((n) => n.nodeName),
                    ['#text', 'small', '#text'],
                );
                assert(!content(el.childNodes[0]).trim());
                el.childNodes.splice(0, 2);
                return '<li>' + serializeOuter(el) + '</li>';
            }
            if (url !== archive) {
                const heading = select(el, 'h1')[0];
                heading.tagName = heading.nodeName = 'h2';
            }
            const sizes =
                attr(el, 'data-story') === 'ST-001'
                    ? '(max-width: 740px) min(76vw, 350px), min(39.3vw, 531px)'
                    : 'min(90vw, 680px)';
            for (const picture of select(el, 'picture')) {
                const width = Number(attr(select(picture, 'img')[0], 'width'));
                for (const tag of [...select(picture, 'source'), ...select(picture, 'img')]) {
                    const a = tag.attrs.find((a) => a.name === 'sizes')!;
                    assert.equal(a.value, sizes);
                    a.value = '(max-width: ' + (width + 16) + 'px) calc(100vw - 16px), ' + width + 'px';
                }
            }
            for (const video of select(el, 'video')) {
                const preload = video.attrs.find((a) => a.name === 'preload')!;
                assert.equal(preload.value, 'none');
                preload.value = 'metadata';
            }
            return serializeOuter(el);
        })
        .join('');
    return (
        '<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>RU</title></head><body>' +
        (url === '/' ? '<nav><ol>' + html + '</ol></nav>' : html) +
        '</body></html>'
    );
}
