import { readFileSync } from 'node:fs';

const positions = [1, 12, 28, 33, 50, 56, 57, 58];
export const expected = readFileSync('../docs/baseline/anchors.csv', 'utf8').trim().split('\n').slice(1).map(row => {
    const [number, id] = row.split(',');
    const href = positions.includes(Number(number)) ? '/ru/stories/' + id + '/' : '/ru/stories/archive/#' + id;
    return { id, href, label: 'Пример ST-' + number.padStart(3, '0') };
});
