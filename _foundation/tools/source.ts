import { parse, type DefaultTreeAdapterMap } from 'parse5';
import { check } from '../src/lib/graph.ts';
import { record, type Block, type Item } from './model.ts';
import { baseline } from '../src/lib/baseline.ts';

type Element = DefaultTreeAdapterMap['element'];
type Parent = DefaultTreeAdapterMap['parentNode'];
export function elements(parent: Parent, strict = true) {
    return parent.childNodes.filter((node): node is Element => {
        if ('tagName' in node) return true;
        check(!strict || ('value' in node && /^[\t\n ]*$/.test(node.value)), 'DOM', 'unexpected content');
        return false;
    });
}
export function find(parent: Parent, tag: string): Element[] {
    return elements(parent, false).flatMap(e => [...(e.tagName === tag ? [e] : []), ...find(e, tag)]);
}
export function attrs(e: Element, allowed: string[]) {
    check(e && e.attrs.every(a => allowed.includes(a.name)), e?.tagName, 'unexpected attributes');
    return Object.fromEntries(e.attrs.map(a => [a.name, a.value]));
}
export function literal(e: Element) {
    return e.childNodes.map(n => {
        check('value' in n, e.tagName, 'unsupported inline node');
        return n.value;
    }).join('');
}
function items(ul: Element): Item[] {
    const cls = attrs(ul, ['class']).class;
    check(ul.tagName === 'ul' && (!cls || cls === 'list-reset'), 'list', 'unsupported list');
    return elements(ul).map(li => {
        attrs(li, []);
        const nested = elements(li, false);
        check(li.tagName === 'li' && nested.length <= 1, 'list', 'invalid item');
        if (!nested.length) return { text: literal(li), children: [] };
        const [first, last] = li.childNodes;
        check(li.childNodes.length === 2 && 'value' in first && last === nested[0], 'li', 'unexpected order');
        return { text: first.value, children: items(nested[0]) };
    });
}

type Bind = (path: string, kind: 'image' | 'video', block: number) => string;
export function extract(article: Element, bind: Bind) {
    const [heading, ...nodes] = elements(article);
    const cls = attrs(heading, ['class']).class;
    check(heading.tagName === 'h2' && (!cls || cls === 'h2'), 'title', 'expected h2');
    const blocks: Block[] = [];
    function image(node: Element, target?: string) {
        const a = attrs(node, ['src', 'alt', 'loading', 'width', 'height', ...(target ? ['class', 'id'] : [])]);
        check(node.tagName === 'img' && (!target || (a.id === target && a.class === 'hide')), 'image', 'wrong target');
        return { mediaId: bind(a.src, 'image', blocks.length + 1), ...(a.alt === undefined ? {} : { alt: a.alt }) };
    }
    for (let i = 0; i < nodes.length; i++) {
        const node = nodes[i];
        switch (node.tagName) {
            case 'p': {
                attrs(node, []);
                const [link] = elements(node, false);
                if (!link) {
                    blocks.push({ kind: 'paragraph', text: literal(node) });
                    break;
                }
                const a = attrs(link, ['href', 'onclick']);
                const target = attrs(article, ['id']).id + '-1';
                check(link.tagName === 'a' && node.childNodes.length === 1 && a.href === '' &&
                    a.onclick === "getElementById('" + target + "').classList.toggle('hide'); return false;",
                'answer', 'unsupported link');
                blocks.push({ kind: 'answer', question: literal(link), ...image(nodes[++i], target) });
                break;
            }
            case 'span':
                check(attrs(node, ['class']).class === 'italic', 'subtitle', 'unknown span');
                blocks.push({ kind: 'subtitle', text: literal(node) });
                break;
            case 'ul': blocks.push({ kind: 'list', items: items(node) }); break;
            case 'img': blocks.push({ kind: 'image', ...image(node) }); break;
            case 'video': {
                attrs(node, ['controls', 'autoplay', 'muted', 'loop', 'width', 'height']);
                const children = elements(node);
                const src = attrs(children[0], ['src', 'type']);
                check(children.length === 1 && children[0].tagName === 'source' && src.type === 'video/mp4',
                    'video', 'invalid source');
                blocks.push({ kind: 'video', mediaId: bind(src.src, 'video', blocks.length + 1) });
                break;
            }
            default: throw Error('unsupported block: ' + node.tagName);
        }
    }
    return { title: literal(heading), blocks };
}
export function source(html: string, positions: { id: string, path: string, kind: string, storyId: string }[]) {
    const doc = parse(html);
    const articles = find(doc, 'article');
    const menu = find(doc, 'nav');
    check(menu.length === 1, 'nav', 'expected single menu');
    const links = find(menu[0], 'li');
    check(articles.length === baseline.length && links.length === baseline.length, 'source', 'wrong count');
    let index = 0;
    const entries = baseline.map((story, i) => {
        const article = articles[i];
        const link = elements(links[i]);
        check(attrs(article, ['id']).id === story.legacyAnchor && link.length === 1 && link[0].tagName === 'a' &&
            attrs(link[0], ['href']).href === '#' + story.legacyAnchor, story.id, 'article/menu order');
        const { title, blocks } = extract(article, (path, kind) => {
            const m = positions[index++];
            check(m && m.path === path && m.kind === kind && m.storyId === story.id, story.id, 'placement ' + index);
            return m.id;
        });
        const template = 'templates/blocks/stories/' + story.legacyAnchor + '.pug';
        const meta = record.parse({ ...story, template, locale: 'ru', title, menuLabel: literal(link[0]),
            sourceRef: 'REF-STORY' + story.id.slice(3), sourceRevision: 1 });
        return { ...meta, blocks };
    });
    check(index === positions.length, 'source', 'missing media');
    return entries;
}
