import { catalog, type Catalog } from './catalog.ts';
import { example } from './example.ts';
import { join } from 'node:path';
import { z } from 'zod';
import { baseline } from '../src/lib/baseline.ts';
import { read, loadCorpus, workspace } from '../tools/corpus.ts';
import { view, type View } from '../tools/check-media.ts';
import type { Record06 } from '../tools/media.ts';
import type { Entry } from '../tools/model.ts';

const line = z.string().trim().min(1);
export const editorial = z.strictObject({
    name: line,
    intro: line,
    world: line,
    about: line,
    author: line,
    start: z
        .array(z.string())
        .min(1)
        .refine(
            (ids) =>
                ids[0] === baseline[0].id &&
                new Set(ids).size === ids.length &&
                ids.every((id) => baseline.some((e) => e.id === id)),
        ),
    cover: z.string().regex(/^M-\d{3}$/),
});
export type Book = {
    collection?: Catalog;
    entries: Entry[];
    prepared: Map<string, View>;
    copy: z.infer<typeof editorial>;
};

export async function book(): Promise<Book> {
    if (!process.env.LEV_PRIVATE) return sample();
    const root = workspace(process.env.LEV_PRIVATE);
    const { entries } = await loadCorpus(join(root, 'input'));
    const copy = editorial.parse(JSON.parse(read(join(root, 'editorial.json'))));
    const { rows, mode }: { rows: Record06[]; mode: string } = JSON.parse(read(join(root, 'run-a/manifest.json')));
    if (mode !== 'approved' || !rows.some((r) => r.id === copy.cover && r.role === 'illustration'))
        throw Error('Unapproved cover');
    const collection =
        process.env.LEV_CATALOG === '1'
            ? catalog(
                  entries,
                  JSON.parse(read(join(root, 'catalog.json'))),
                  JSON.parse(read(join(root, 'gallery-a/manifest.json'))).rows,
                  read(join(root, 'verified-destination.txt')).trim(),
              )
            : undefined;
    return { entries, collection, prepared: new Map(rows.map((r) => [r.id, view(r)])), copy };
}

export function sample(): Book {
    const entries = baseline.map((s): Entry => ({
        ...s,
        sourceRef: 'REF-STORY' + s.id.slice(3),
        sourceRevision: 1,
        locale: 'ru',
        template: 'templates/blocks/stories/' + s.legacyAnchor + '.pug',
        title: 'Пример ' + s.id,
        menuLabel: 'Пункт ' + s.id,
        blocks: [{ kind: 'paragraph', text: 'Тестовый абзац ' + s.id }],
    }));
    entries[1].blocks.push(
        { kind: 'subtitle', text: 'Подзаголовок' },
        { kind: 'list', items: [{ text: 'Пункт', children: [{ text: 'Вложение', children: [] }] }] },
    );
    entries[0].blocks.unshift({ kind: 'image', mediaId: 'M-001' });
    entries[1].blocks.push({ kind: 'answer', mediaId: 'M-002', question: 'Ответ' });
    const files = (['avif', 'webp', 'png'] as const).map((format) => ({
        path: 'sample.' + format,
        format,
        width: 32,
        height: 16,
        bytes: 0,
        sha256: '',
        mime: 'image/' + format,
    }));
    const prepared = new Map(['M-001', 'M-002'].map((id) => [id, { id, files, ru: 'Прямоугольник' }]));
    return {
        entries,
        collection: example(entries, prepared.get('M-001')!).build(),
        prepared,
        copy: {
            name: 'Пример',
            intro: 'Введение',
            world: 'Описание',
            author: 'Подпись',
            about: 'Об авторе проекта',
            cover: 'M-001',
            start: ['ST-001', 'ST-002'],
        },
    };
}
