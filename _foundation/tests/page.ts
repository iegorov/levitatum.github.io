import assert from 'node:assert/strict';
import { parse, type DefaultTreeAdapterMap } from 'parse5';

// This fixture has no active elements and only one resource URL.
export function validatePageAndGetImagePath(html: string): string {
    const document = parse(html, { onParseError: error => assert.fail(error.code) });
    const elements: DefaultTreeAdapterMap['element'][] = [];

    function visit(node: DefaultTreeAdapterMap['node']) {
        assert.notEqual(node.nodeName, '#comment');
        if ('value' in node && node.value.trim()) {
            const parent = node.parentNode?.nodeName;
            assert.ok(parent === 'title' || parent === 'h1', 'Unexpected text');
        }
        if ('tagName' in node) elements.push(node);
        if ('childNodes' in node) node.childNodes.forEach(visit);
    }
    visit(document);
    assert.deepEqual(elements.map(element => element.tagName),
        ['html', 'head', 'meta', 'title', 'body', 'h1', 'img']);

    for (const element of elements) {
        const attrs = Object.fromEntries(element.attrs.map(({ name, value }) => [name, value]));
        switch (element.tagName) {
            case 'html':
                assert.deepEqual(attrs, { lang: 'ru' });
                break;
            case 'meta':
                assert.deepEqual(attrs, { charset: 'utf-8' });
                break;
            case 'title':
            case 'h1':
                assert.deepEqual(attrs, {});
                assert.deepEqual(element.childNodes.map(n => 'value' in n ? n.value : null),
                    ['Статическая проверка']);
                break;
            case 'img': {
                const { src, loading, decoding, ...rest } = attrs;
                assert.match(src, /^\/_astro\/[\w.-]+\.webp$/);
                assert.deepEqual(rest, { width: '16', height: '8', alt: 'Синий прямоугольник' });
                assert.ok(!loading || loading === 'lazy');
                assert.ok(!decoding || decoding === 'async');
                return src.slice(1);
            }
            default:
                assert.deepEqual(attrs, {});
        }
    }
    assert.fail('Missing image');
}
