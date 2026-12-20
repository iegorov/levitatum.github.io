import markdown from '@eslint/markdown';
import { defineConfig } from 'eslint/config';
import astro from 'eslint-plugin-astro';
import ts from 'typescript-eslint';

export default defineConfig(
    { ignores: ['dist/**', 'dist-reading/**', '.astro/**'] },
    { files: ['**/*.ts'], extends: [ts.configs.recommended] },
    astro.configs.recommended,
    {
        files: ['**/*.astro'],
        languageOptions: { parserOptions: { parser: ts.parser } },
    },
    markdown.configs.recommended,
);
