import { z } from 'zod';
import { dataset } from '../src/lib/schema.ts';
import { check } from '../src/lib/graph.ts';

const [image, video] = dataset.shape.media.element.options;
const position = { storyId: dataset.shape.stories.element.shape.id, bytes: z.int().positive(),
    block: z.int().positive() };
export const original = z.discriminatedUnion('kind', [
    image.omit({ status: true }).extend(position),
    video.omit({ status: true, posterId: true, posterFrame: true }).extend({ ...position, audio: z.boolean(),
        frames: z.int().positive(), brand: z.string(), codec: z.literal('h264') }),
]);
const literal = z.string().regex(/^[^<>{}\r\0]*$/);
const mediaId = image.shape.id;
const list = z.strictObject({
    text: literal,
    get children(): z.ZodArray<typeof list> { return z.array(list); },
});
const block = z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('paragraph'), text: literal }),
    z.strictObject({ kind: z.literal('subtitle'), text: literal.min(1) }),
    z.strictObject({ kind: z.literal('list'), items: z.array(list).min(1) }),
    z.strictObject({ kind: z.literal('image'), mediaId, alt: literal.optional() }),
    z.strictObject({ kind: z.literal('video'), mediaId }),
    z.strictObject({ kind: z.literal('answer'), mediaId, question: literal.min(1), alt: literal.optional() }),
]);
export const record = dataset.shape.stories.element.omit({ themeIds: true, entityIds: true }).extend({
    locale: z.literal('ru'), title: literal.min(1), menuLabel: literal.min(1),
    sourceRevision: z.literal(1), template: z.string().regex(/^templates\/blocks\/stories\/[a-z0-9-]+\.pug$/),
});
export type Block = z.infer<typeof block>;
export type Item = z.infer<typeof list>;
export type Original = z.infer<typeof original>;
export type Entry = z.infer<typeof record> & { blocks: Block[] };

// Literal Markdown paragraphs. Escape ASCII punctuation so Markdown syntax
// and literal entity spellings never compete with a marker.
function paragraph(text: string) {
    return text.replace(/[!-/:-@[-`{-~]/g, '\\$&').replaceAll('\n', '&#10;')
        .replace(/^ +| +$/g, spaces => '&#32;'.repeat(spaces.length)) || '::empty';
}
export function markdown(blocks: Block[]) {
    return z.array(block).min(1).parse(blocks).map(b => {
        if (b.kind === 'paragraph') return paragraph(b.text);
        const { kind, ...data } = b;
        return '::' + kind + ' ' + JSON.stringify(data);
    }).join('\n\n') + '\n';
}
export function readBody(body: string): Block[] {
    const blocks = body.slice(0, -1).split('\n\n').map(part => {
        if (part.startsWith('::') && part !== '::empty') {
            const space = part.indexOf(' ');
            return block.parse({ ...JSON.parse(part.slice(space + 1)), kind: part.slice(2, space) });
        }
        return block.parse({ kind: 'paragraph', text: part === '::empty' ? '' :
            part.replace(/\\(.)|&#(10|32);/g, (_, char, code) => char ?? String.fromCharCode(Number(code))) });
    });
    check(markdown(blocks) === body, 'Markdown', 'unsafe or noncanonical input');
    return blocks;
}
