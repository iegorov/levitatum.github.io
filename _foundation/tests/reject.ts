import { readFileSync } from 'node:fs';
import { routes } from '../src/lib/routes.ts';
import { frozen } from '../src/content/sample.ts';

try {
    routes(JSON.parse(readFileSync(0, 'utf8')), frozen, 'R1');
} catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
}
