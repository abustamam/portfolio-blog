// @ts-check

import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import { defineConfig } from 'astro/config';

import tailwindcss from '@tailwindcss/vite';

import { isAiPath } from './src/consts/hosts.ts';
import remarkSmartypantsHeadings from './src/plugins/remark-smartypants-headings.mjs';

// https://astro.build/config
export default defineConfig({
  site: 'https://bustamam.tech',
  integrations: [
    mdx(),
    sitemap({
      // Redirect-only pages (harmless if they do not exist), then every page the AI host
      // serves: those are in dist/ai-sitemap.xml (scripts/build-ai-sitemap.mjs).
      filter: (page) =>
        !/\/work\/(cdk-global|embedded-insurance)\/?$/.test(page) &&
        !/\/ai-demo\/?$/.test(page) && // served on ai-demo.bustamam.tech; redirects from here
        !isAiPath(new URL(page).pathname),
    }),
  ],
  markdown: {
    // Replaced by remarkSmartypantsHeadings (see the plugin for why).
    smartypants: false,
    remarkPlugins: [remarkSmartypantsHeadings],
    shikiConfig: {
      themes: {
        light: 'github-light',
        dark: 'github-dark',
      },
      defaultColor: false,
    },
  },
  vite: {
    plugins: [tailwindcss()],
  },
});