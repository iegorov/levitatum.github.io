import { z } from 'zod';
import { check } from '../src/lib/graph.ts';
import type { Original } from './model.ts';

const line = z.string().trim().min(1).regex(/^[^<>\p{Cc}]+$/u);
const fields = {
    id: line, storyId: line, block: z.int().positive(), path: line, sha256: line,
    sourceRef: line, revision: z.literal('e17829a4cea18a2e424367a4d539f6d09b2fcc39'),
    holder: line, basis: line, date: z.iso.date(), responsible: line, restrictions: line,
    identity: z.literal(true), transform: z.literal(true), publish: z.enum(['pending', 'confirmed']),
    approval: z.strictObject({ by: line, date: z.iso.date(), evidence: line }).optional(),
    ru: line.regex(/[А-Яа-яЁё]/), status: z.enum(['review', 'approved']),
};
export const decision = z.discriminatedUnion('role', [
    z.strictObject({ ...fields, role: z.enum(['illustration', 'answer']), photo: z.boolean() }),
    z.strictObject({ ...fields, role: z.literal('video'), posterId: z.string().regex(/^M-(?:17[1-9]|1[89]\d|[2-9]\d\d|[1-9]\d{3,})$/),
        frame: z.int().nonnegative(), posterStatus: z.enum(['review', 'approved']) }),
]);
export type Decision = z.infer<typeof decision>;

export function authorize(rows: unknown, originals: Original[], roles: string[], mode: string) {
    const decisions = decision.array().parse(rows);
    check(['review', 'approved'].includes(mode) && decisions.length === originals.length, 'rights', 'scope');
    const ids = new Set(originals.map(m => m.id));
    check(ids.size === originals.length, 'rights', 'duplicate');
    for (const [i, d] of decisions.entries()) {
        const m = originals[i];
        check(d.id === m.id && d.storyId === m.storyId && d.block === m.block && d.path === m.path &&
            d.sourceRef === m.sourceRef && d.sha256 === m.sha256 && d.role === roles[i], m.id, 'identity');
        check(d.status === 'approved' ? d.publish === 'confirmed' && d.approval : mode === 'review', m.id, 'review pending');
        if (d.role === 'video') {
            check(m.kind === 'video' && !m.audio && d.frame < m.frames && !ids.has(d.posterId) &&
                (mode === 'review' || d.posterStatus === 'approved'), m.id, 'poster or audio');
            ids.add(d.posterId);
        } else check(m.kind === 'image', m.id, 'role');
    }
    return decisions;
}
