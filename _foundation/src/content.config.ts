import { verifyAssets } from './lib/assets.ts';
import { defineCollection } from 'astro:content';
import { z } from 'zod';
import { frozen, sample } from './content/sample.ts';
import { routes } from './lib/routes.ts';

const catalog = defineCollection({
    loader: async () => {
        const data = sample();
        const { toc, pages } = routes(data, frozen, 'R1');
        await verifyAssets(data.media);
        return [...pages].map(([url, page]) => ({
            id: url === '/' ? 'home' : url.slice(1, -1), url, ...page, toc: url === '/' ? toc : [],
        }));
    },
    schema: z.strictObject({
        id: z.string(), url: z.string(), title: z.string(),
        articles: z.array(z.strictObject({ id: z.string(), label: z.string() })),
        toc: z.array(z.strictObject({ id: z.string(), href: z.string(), label: z.string() })),
    }),
});
export const collections = { catalog };
