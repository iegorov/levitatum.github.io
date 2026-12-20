import { storyHref } from '../../src/lib/routes.ts';
import type { Book } from '../data.ts';
import type { Contract } from './events.ts';

export function contract({ entries, collection }: Book): Contract {
    if (!collection) throw Error('Catalog required');
    const cards = [...collection.world, ...collection.studio];
    return {
        stories: Object.fromEntries(entries.map((e) => [e.id, storyHref(e)])),
        works: Object.fromEntries(cards.map((c) => [c.id, { href: c.href, stories: c.stories.map((s) => s.id) }])),
        contact: collection.contact.url,
    };
}
