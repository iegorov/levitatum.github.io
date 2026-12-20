import { parse, type DefaultTreeAdapterMap } from 'parse5';
import { check } from '../src/lib/graph.ts';
import { digest } from '../src/lib/assets.ts';

type Node = DefaultTreeAdapterMap['node'];
type Element = DefaultTreeAdapterMap['element'];
function children(node: Node): Node[] {
    return 'childNodes' in node ? node.childNodes : [];
}
export function select(node: Node, tag: string): Element[] {
    return children(node).flatMap(n => [
        ...('tagName' in n && n.tagName === tag ? [n] : []), ...select(n, tag),
    ]);
}
const attr = (e: Element, key: string) => e.attrs.find(a => a.name === key)?.value;
function structural(parent: Element) {
    return children(parent).filter((n): n is Element => {
        if ('tagName' in n) return true;
        check('value' in n && /^[ \n\t]*$/.test(n.value), parent.tagName, 'unexpected text');
        return false;
    });
}
const text = (e: Element) => children(e).map(n => {
    check('value' in n, e.tagName, 'expected literal');
    return n.value.normalize('NFC');
}).join('');
function list(e: Element): unknown[] {
    return structural(e).map(li => {
        check(li.tagName === 'li', 'list', 'expected li');
        return children(li).map(n => {
            if ('value' in n) return n.value.normalize();
            check('tagName' in n && n.tagName === 'ul', 'li', 'unexpected child');
            return list(n);
        });
    });
}

type Position = { path: string, id: string, storyId: string, kind: string, width?: number, height?: number };
export function journal(article: Element, id: string, media: Position[], rendered: boolean) {
    const log: unknown[] = [];
    let cursor = 0;
    function placement(node: Element) {
        const m = media[cursor++];
        const video = node.tagName === 'video';
        check(m && m.storyId === id && m.kind === (video ? 'video' : 'image'), id, 'media count/type');
        const sources = video ? structural(node) : [node];
        check(sources.length === 1 && sources[0].tagName === (video ? 'source' : 'img') &&
            attr(sources[0], 'src') === (rendered ? '/' : '') + m.path, id, 'wrong source ' + m.id);
        if (rendered) {
            check(attr(node, 'data-media') === m.id, id, 'media ID');
            check(attr(node, 'width') === String(m.width) && attr(node, 'height') === String(m.height),
                m.id, 'dimensions');
            if (video) check(attr(node, 'controls') !== undefined && attr(node, 'autoplay') === undefined &&
                attr(node, 'preload') === 'metadata' && attr(sources[0], 'type') === 'video/mp4', id, 'video attributes');
        }
        return [m.kind, m.id, attr(node, 'alt') ?? null];
    }
    const nodes = structural(article);
    for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i];
        const name = n.tagName;
        if (name === 'h2') log.push(['title', text(n)]);
        else if (name === 'ul') log.push(['list', list(n)]);
        else if (name === 'img' || name === 'video') log.push(placement(n));
        else if (name === (rendered ? 'i' : 'span')) {
            check(rendered || attr(n, 'class') === 'italic', id, 'format');
            log.push(['italic', text(n)]);
        } else if (!rendered && name === 'p' && select(n, 'a').length) {
            const [link] = structural(n);
            const hidden = nodes[++i];
            check(children(n).length === 1 && attr(hidden, 'class') === 'hide', id, 'answer');
            log.push(['answer', text(link), placement(hidden)]);
        } else if (rendered && name === 'details') {
            const parts = structural(n);
            check(parts.length === 2 && parts[0].tagName === 'summary' && parts[1].tagName === 'img' &&
                attr(n, 'open') === undefined, id, 'disclosure');
            log.push(['answer', text(parts[0]), placement(parts[1])]);
        } else if (name === 'p') log.push(['paragraph', text(n)]);
        else throw Error(id + ': unexpected block ' + name);
    }
    check(cursor === media.length, id, 'missing media');
    return log;
}
export function compare(id: string, expected: unknown[], actual: unknown[]) {
    for (let i = 0; i < Math.max(expected.length, actual.length); i++) {
        if (JSON.stringify(expected[i]) !== JSON.stringify(actual[i])) {
            throw Error(id + ' block ' + i + ': ' + JSON.stringify({ expected: expected[i], actual: actual[i] }));
        }
    }
    return digest(JSON.stringify(expected));
}

const allowed = new Map<string, string[]>([
    ['html', ['lang']], ['head', []], ['title', []], ['meta', ['charset']], ['body', []],
    ['nav', []], ['ol', []], ['li', []], ['a', ['id', 'href']], ['article', ['id', 'data-story']],
    ['h2', []], ['p', []], ['i', []], ['ul', []], ['details', []], ['summary', []],
    ['img', ['width', 'height', 'src', 'alt', 'data-media']],
    ['video', ['width', 'height', 'controls', 'preload', 'data-media']], ['source', ['type', 'src']],
]);

function validatePage(html: string, home: boolean) {
    const page = parse(html, { onParseError: err => { throw Error(err.code); } });
    const ids = new Set<string>();
    function validate(node: Node) {
        if ('tagName' in node) {
            const keys = allowed.get(node.tagName);
            check(keys && node.attrs.every(a => keys.includes(a.name)), node.tagName, 'unexpected markup');
            const id = attr(node, 'id');
            if (id !== undefined) {
                check(!ids.has(id), 'id', 'duplicate');
                ids.add(id);
            }
        }
        children(node).forEach(validate);
    }
    validate(page);
    const head = select(page, 'head')[0];
    check(structural(head).map(n => n.tagName).join() === 'meta,title' &&
        attr(structural(head)[0], 'charset') === 'utf-8', 'head', 'unexpected metadata');
    const content = structural(select(page, 'body')[0]);
    if (home) {
        const only = (nodes: Element[], name: string) => {
            check(nodes.length === 1 && nodes[0].tagName === name, name, 'unexpected toc');
            return nodes[0];
        };
        const ol = only(structural(only(content, 'nav')), 'ol');
        for (const li of structural(ol)) {
            check(li.tagName === 'li', 'toc', 'expected li');
            only(structural(li), 'a');
        }
    } else check(content.every(e => e.tagName === 'article'), 'body', 'unexpected content outside articles');
    return page;
}

type Route = { id: string, legacyAnchor: string, href: string };
export function audit(source: string, pages: Map<string, string>, routes: Route[], media: Position[]) {
    const doc = parse(source);
    const originals = select(doc, 'article');
    const labels = select(select(doc, 'nav')[0], 'a').filter(a => a.parentNode?.nodeName === 'li');
    const home = parse(pages.get('/')!);
    const links = select(home, 'a');
    check([originals, labels, links].every(a => a.length === routes.length), 'stories', 'count mismatch');
    const bodies = new Map<string, Element>();
    for (const [url, html] of pages) {
        const page = validatePage(html, url === '/');
        const articles = select(page, 'article');
        const expected = routes.filter(r => r.href.split('#')[0] === url);
        check(articles.length === expected.length && !select(page, 'script').length, url, 'unexpected page content');
        articles.forEach((a, i) => {
            const r = expected[i];
            check(attr(a, 'id') === r.legacyAnchor && attr(a, 'data-story') === r.id && !bodies.has(r.id),
                r.id, 'duplicate or wrong article order');
            bodies.set(r.id, a);
        });
    }
    return routes.map(({ id, legacyAnchor, href }, i) => {
        check(attr(originals[i], 'id') === legacyAnchor && attr(labels[i], 'href') === '#' + legacyAnchor &&
            attr(links[i], 'id') === legacyAnchor && attr(links[i], 'href') === href && bodies.has(id), id, 'route');
        const uses = media.filter(m => m.storyId === id);
        const before = [text(labels[i]), ...journal(originals[i], id, uses, false)];
        const after = [text(links[i]), ...journal(bodies.get(id)!, id, uses, true)];
        return { id, sha256: compare(id, before, after), before, after };
    });
}
