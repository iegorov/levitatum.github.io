import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import test from 'node:test';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parse } from 'parse5';
import { extract, find, source } from '../tools/source.ts';
import { audit, compare, journal, select } from '../tools/journal.ts';
import { markdown, readBody, record, type Block } from '../tools/model.ts';
import { baseline } from '../src/lib/baseline.ts';
import { dataset } from '../src/lib/schema.ts';
import { loadCorpus, workspace } from '../tools/corpus.ts';

const media = ['one.png', 'two.mp4', 'three.png'].map((path, i) => ({
    id: 'M-00' + (i + 1), width: 4, height: 3, path, kind: i === 1 ? 'video' : 'image', storyId: 'ST-001',
}));
const list = '<ul><li>А<ul><li>Б</li></ul></li><li>В</li></ul>';
const original = `<article id="s"><h2>Тема</h2><span class="italic">Тень</span>
<p> Ёж  &amp;amp; *.! </p><p></p>${list}<img src="one.png" alt="А">
<video><source src="two.mp4" type="video/mp4"></video>
<p><a href="" onclick="getElementById('s-1').classList.toggle('hide'); return false;">Где?</a></p>
<img class="hide" id="s-1" src="three.png"></article>`;
const expected: Block[] = [
    { kind: 'subtitle', text: 'Тень' }, { kind: 'paragraph', text: ' Ёж  &amp; *.! ' },
    { kind: 'paragraph', text: '' },
    { kind: 'list', items: [{ text: 'А', children: [{ text: 'Б', children: [] }] }, { text: 'В', children: [] }] },
    { kind: 'image', mediaId: 'M-001', alt: 'А' }, { kind: 'video', mediaId: 'M-002' },
    { kind: 'answer', mediaId: 'M-003', question: 'Где?' },
];
const body = `<article id="s" data-story="ST-001"><h2>Тема</h2><i>Тень</i>
<p> Ёж  &amp;amp; *.! </p><p></p>${list}<img src="/one.png" alt="А" width="4" height="3" data-media="M-001">
<video width="4" height="3" data-media="M-002" controls preload="metadata"><source src="/two.mp4" type="video/mp4"></video>
<details><summary>Где?</summary><img width="4" height="3" data-media="M-003" src="/three.png"></details></article>`;
const entry = { legacyAnchor: 's', id: 'ST-001', href: '/s/' };
const home = '<a id="s" href="/s/">Пункт</a>';
const html = '<nav><li><a href="#s">Пункт</a></li></nav>' + original;
const pageOf = (content: string) =>
    '<!doctype html><html><head><meta charset="utf-8"><title>T</title></head><body>' + content + '</body></html>';
const run = (page: string, menu = home) => audit(html, new Map([['/', pageOf('<nav><ol><li>' + menu + '</li></ol></nav>')], ['/s/', pageOf(page)]]), [entry], media);
const extractOne = (s: string) => extract(find(parse(s), 'article')[0], path => media.find(m => m.path === path)!.id);

test('all observed structures, literal Markdown and independent HTML journal', () => {
    const extracted = extractOne(original);
    assert.deepEqual(extracted, { title: 'Тема', blocks: expected });
    assert.deepEqual(readBody(markdown(extracted.blocks)), expected);
    const tricky: Block[] = [{ kind: 'paragraph', text: '::empty\n\n# &#32; [a](b) \\ ~ * ' }];
    assert.deepEqual(readBody(markdown(tricky)), tricky);
    const before = journal(select(parse(original), 'article')[0], entry.id, media, false);
    assert.deepEqual(before.slice(-3), [['image', 'M-001', 'А'], ['video', 'M-002', null],
        ['answer', 'Где?', ['image', 'M-003', null]]]);
    assert.equal(run(body).length, 1);
    assert.equal(run(body.replace('Ё', 'Е\u0308')).length, 1);
    assert.throws(() => compare('ST-001', before, before.slice(1)), /ST-001 block 0/);
});

test('refuse unsupported DOM, execution, unknown markers and unsafe paths', () => {
    for (const extra of ['<hr>', '<p><b>X</b></p>', '<p onclick="x">X</p>', '<p><a href="javascript:x">X</a></p>',
        '<img src="../one.png">', '<img src="https://test.invalid/a">', 'unwrapped']) {
        assert.throws(() => extractOne(original.replace('</article>', extra + '</article>')));
    }
    for (const md of ['::other {}', '<script>', '{expr}', '::video {"mediaId":"../x"}', '[a](javascript:x)', '::list {}']) {
        assert.throws(() => readBody(md + '\n'));
    }
    assert.throws(() => workspace('.'), /private copy required/);
});

test('loss, duplication, punctuation, spaces, heading, menu, nesting, media and answer changes fail', () => {
    for (const modified of ['', body + body, body + '<p>duplicate</p>', body.replace('<p>', '<p hidden>'),
        body.replace('<img', '<img srcset="x"'), body.replace('width="4"', 'width="5"'), body.replace('Ё', 'Е'), body.replace('  &', ' &'),
        body.replace('!', '?'), body.replace('Тема', 'Тема.'), body.replace('Где?', 'Где'),
        body.replace('<p></p>', ''), body.replace('<p></p>', '<p></p><p></p>'),
        body.replace(list, '<ul><li>А</li><li>Б</li><li>В</li></ul>'),
        body.replace('<p></p>' + list, list + '<p></p>'), body.replace('one.png', 'three.png'),
        body.replace('M-003', 'M-001'), body.replace(/<img[^>]+>/, ''), body.replace('controls', 'controls autoplay')]) {
        assert.throws(() => run(modified));
    }
    assert.throws(() => run(body, home.replace('Пункт', 'Пункты')));
    assert.throws(() => run(body, home + body));
});

test('synthetic full order and publication boundary', async t => {
    const menu = baseline.map(s => '<li><a href="#' + s.legacyAnchor + '">Пункт</a></li>');
    const articles = baseline.map(s => '<article id="' + s.legacyAnchor + '"><h2>Тема</h2><p>А</p></article>');
    const input = '<nav>' + menu.join('') + '</nav>';
    const entries = source(input + articles.join(''), []);
    const { blocks, ...meta } = entries[0];
    assert.deepEqual(record.parse(JSON.parse(JSON.stringify(meta))), meta);
    assert.equal(blocks.length, 1);
    assert.throws(() => dataset.shape.stories.element.parse(meta));
    assert.throws(() => dataset.shape.texts.element.parse(meta));
    assert.throws(() => source(input + articles.slice(1).join(''), []));
    assert.throws(() => source(input + articles.reverse().join(''), []));
    const dir = mkdtempSync(join(tmpdir(), 'lev05-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    await assert.rejects(loadCorpus(dir), /deep-equal/);
    for (const src of ['../one.png', 'https://test.invalid/a']) {
        assert.throws(() => source(input + articles.toReversed().join('').replace('<p>А</p>', '<img src="' + src + '">'),
            [media[0]]), /ST-001: placement 1/);
    }
});

test('isolated Astro build renders imported synthetic Markdown, including nested list and answer', t => {
    const cwd = mkdtempSync(join(tmpdir(), 'lev05-page-'));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    symlinkSync(resolve('node_modules'), join(cwd, 'node_modules'), 'dir');
    mkdirSync(join(cwd, 'src/pages'), { recursive: true });
    for (const name of ['Article.astro', 'List.astro', 'Media.astro']) cpSync('proof/' + name, join(cwd, 'src', name));
    cpSync('package.json', join(cwd, 'package.json'));
    const extracted = extractOne(original);
    const fixture = { ...entry, title: extracted.title, blocks: readBody(markdown(extracted.blocks)) };
    writeFileSync(join(cwd, 'src/input.json'), JSON.stringify({ entry: fixture, media }));
    writeFileSync(join(cwd, 'astro.config.mjs'), 'export default { compressHTML: false };');
    writeFileSync(join(cwd, 'src/pages/index.astro'), `---
import Article from '../Article.astro';
import data from '../input.json';
const media = new Map(data.media.map(m => [m.id, m]));
---
<!doctype html><html><head><meta charset="utf-8"><title>T</title></head>
<body><Article entry={data.entry} media={media} /></body></html>`);
    execFileSync('npm', ['run', 'build'], { cwd });
    const actual = readFileSync(join(cwd, 'dist/index.html'), 'utf8');
    const menu = pageOf('<nav><ol><li>' + home + '</li></ol></nav>');
    assert.equal(audit(html, new Map([['/', menu], ['/s/', actual]]), [entry], media).length, 1);
});
