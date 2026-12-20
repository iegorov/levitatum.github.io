import { deepStrictEqual } from 'node:assert';
import { parse, serialize, type DefaultTreeAdapterMap } from 'parse5';
import { check } from '../src/lib/graph.ts';
import { select } from './journal.ts';
import type { View } from './check-media.ts';

type Element = DefaultTreeAdapterMap['element'];
const attrs = (el: Element) => Object.fromEntries(el.attrs.map(a => [a.name, a.value]));
function children(el: Element, names: string) {
    const nodes = el.childNodes.filter(n => !('value' in n && /^\s*$/.test(n.value)));
    check(nodes.map(n => n.nodeName).join() === names, el.tagName, 'unexpected children');
    return nodes as Element[];
}

// Prove each replacement before restoring the exact LEV-05 element for audit().
export function normalize(html: string, previous: string, views: View[]) {
    const doc = parse(html, { onParseError: e => { throw Error(e.code); } });
    const head = select(doc, 'head')[0];
    const [, viewport] = children(head, 'meta,meta,title');
    deepStrictEqual(attrs(viewport), { name: 'viewport', content: 'width=device-width, initial-scale=1' });
    head.childNodes.splice(head.childNodes.indexOf(viewport), 1);
    const old = parse(previous);
    const replacements = [...select(doc, 'picture'), ...select(doc, 'figure')];
    const originals = [...select(old, 'img'), ...select(old, 'video')];
    check(replacements.length === originals.length && originals.length === views.length, 'media', 'count');
    let priority = true;
    replacements.forEach((el, i) => {
        const before = originals[i];
        const id = attrs(before)['data-media'];
        const item = views.find(v => v.id === id)!;
        const { files, poster, ru } = item;
        const last = files.at(-1)!;
        const width = last.width;
        const base = { 'data-media': id, width: String(width), height: String(last.height), style: 'max-width:100%;height:auto' };
        deepStrictEqual(attrs(el), {});
        if (poster) {
            check(el.tagName === 'figure', id, 'video expected');
            const [video, caption] = children(el, 'video,figcaption');
            deepStrictEqual(attrs(video), { ...base, poster: '/' + poster.path, controls: '', preload: 'metadata',
                'aria-describedby': 'alt-' + id });
            deepStrictEqual(attrs(children(video, 'source')[0]), { type: 'video/mp4', src: '/' + last.path });
            deepStrictEqual(attrs(caption), { id: 'alt-' + id });
            check(caption.childNodes.length === 1 && 'value' in caption.childNodes[0] &&
                caption.childNodes[0].value === ru, id, 'video alternative');
        } else {
            check(el.tagName === 'picture', id, 'image expected');
            const [avif, webp, img] = children(el, 'source,source,img');
            const sizes = '(max-width: ' + (width + 16) + 'px) calc(100vw - 16px), ' + width + 'px';
            const set = (format: string) => files.filter(f => f.format === format)
                .map(f => '/' + f.path + ' ' + f.width + 'w').join(', ');
            deepStrictEqual(attrs(avif), { type: 'image/avif', srcset: set('avif'), sizes });
            deepStrictEqual(attrs(webp), { type: 'image/webp', srcset: set('webp'), sizes });
            const eager = priority && el.parentNode?.nodeName !== 'details';
            if (eager) priority = false;
            deepStrictEqual(attrs(img), { ...base, alt: ru, src: '/' + last.path, srcset: set(last.format), sizes,
                ...eager ? { loading: 'eager', fetchpriority: 'high' } : { loading: 'lazy' } });
        }
        const parent = el.parentNode!;
        parent.childNodes[parent.childNodes.indexOf(el)] = before;
        before.parentNode = parent;
    });
    return serialize(doc);
}
