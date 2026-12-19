import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const rows = readFileSync('../docs/baseline/anchors.csv', 'utf8').trimEnd().split(/\r?\n/).slice(1);
const pages = new Set([
    'moy-mir', 'kak-levityane-popadayut-v-nash-mir', 'zimnyaya-levityanskaya-skazka',
    'mirazhniki', 'odnokrylki', 'levityanskiy-zvozdnyy-tu', 'tsvetozhuk', 'zimniy-rassvet',
]);
export const baseline = rows.map((row, i) => {
    const [order, legacyAnchor] = row.split(',');
    if (Number(order) !== i + 1) throw Error('baseline.order: mismatch');
    return {
        id: 'ST-' + order.padStart(3, '0'), originalOrder: i + 1, legacyAnchor,
        publicationMode: pages.has(legacyAnchor) ? 'page' as const : 'collection' as const,
    };
});
const digest = createHash('sha256').update(baseline.map(s => s.legacyAnchor + '\n').join('')).digest('hex');
if (digest !== '44b0112cbabe9f0b12798d76f7d0f7b1608d492f87b4b86282474e48a5283564') {
    throw Error('baseline.legacyAnchor: ADR hash mismatch');
}
