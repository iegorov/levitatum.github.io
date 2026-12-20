import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { checkPages, pathOf, urls, proofBody } from '../tools/reading-check.ts';
import { sample } from '../reading/data.ts';
import { expected } from './expected.ts';
import { join, relative } from 'node:path';

const pages = new Map(urls.map((url) => [url, readFileSync(join('dist-reading', pathOf(url)), 'utf8')]));
const files = readdirSync('dist-reading', { recursive: true, withFileTypes: true }).filter(
    (f) => !f.isDirectory(),
);
assert.deepEqual(
    files.map((f) => relative('dist-reading', join(f.parentPath, f.name))).sort(),
    [
        ...urls.map(pathOf),
        'Neucha-Regular.ttf',
        'Neucha-OFL.txt',
        'sample.avif',
        'sample.webp',
        'sample.png',
    ].sort(),
);
const checked = checkPages(pages, sample());
for (const [url, nodes] of checked) {
    const body = proofBody(url, nodes);
    if (url === '/') {
        for (const row of expected) assert(body.includes('id="' + row.id + '" href="' + row.href + '"'));
    } else {
        for (const e of expected.filter((e) => e.href.split('#')[0] === url))
            assert(body.includes('Тестовый абзац ' + e.label.substring(7)));
    }
}
const archive = '/ru/stories/archive/';
assert(pages.get(archive)!.includes('<details><summary>Ответ</summary>'));
for (const [url, from, to] of [
    ['/', 'id="all"', 'id="main"'],
    ['/', 'href="/ru/about/"', 'href="/en/"'],
    ['/', '</main>', '<script></script></main>'],
    [archive, 'rel="next"', ''],
    [archive, '<article', '<article hidden'],
    [archive, 'alt="Прямоугольник"', 'alt=""'],
    ['/', '/sample.avif', '/lost.avif'],
    ['/', 'src="/sample.png"', 'src="/bad.png"'],
    ['/ru/about/', '/ru/stories/moy-mir/', '/'],
    [archive, '</main>', '<div>Дубль</div></main>'],
    [archive, '<p>', '<p onclick="bad()">'],
]) {
    const broken = new Map(pages);
    broken.set(url, pages.get(url)!.replace(from, to));
    assert.throws(() => checkPages(broken, sample()));
}
console.log('Reading smoke OK: 12 pages, 58 routes, 11 rejection cases');
