import assert from 'node:assert/strict';
import test from 'node:test';
import { validatePageAndGetImagePath } from './page.ts';

const page = `<!doctype html><html lang="ru"><head><meta charset="utf-8">
<title>Статическая проверка</title></head><body><h1>Статическая проверка</h1>
<img src="/_astro/test.webp" width="16" height="8" alt="Синий прямоугольник"></body></html>`;

test('resolves the image relative to dist', () => {
    assert.equal(validatePageAndGetImagePath(page), '_astro/test.webp');
});

for (const [name, changed] of [
    ['external pixel', page.replace('/_astro/', 'https://example.invalid/')],
    ['extra text', page.replace('</body>', 'extra</body>')],
    ['comment', page.replace('</body>', '<!-- extra --></body>')],
    ['script', page.replace('</body>', '<script></script></body>')],
    ['event handler', page.replace('<img ', '<img onload="run()" ')],
    ['external srcset', page.replace('<img ', '<img srcset="//example.invalid/p" ')],
    ['duplicate attribute', page.replace('<img ', '<img width="16" ')],
]) {
    test('rejects ' + name, () => assert.throws(() => validatePageAndGetImagePath(changed), assert.AssertionError));
}
