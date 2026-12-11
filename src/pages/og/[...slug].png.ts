import type { APIRoute, GetStaticPaths } from 'astro';
import { getCollection } from 'astro:content';
import { renderCard, type CardInput } from '../../lib/og-card';
import { renderAiCard } from '../../lib/og-ai';
import { SITE_CARDS } from '../../consts/siteCards';
import { AI_CARDS, guideCards, type AiCard } from '../../consts/aiCards';
import { isPublished } from '../../utils/content';
import { getGuides } from '../ai-guides/_guides';

// Emits /og/{default,consulting,automation,demo}.png (SITE_CARDS), /og/{writing,work,series}/<id>.png and
// /og/ai/<id>.png (the AI training pages and, from the guides collection,
// /og/ai/guides.png plus /og/ai/guides/<id>.png) at build time.
export const getStaticPaths: GetStaticPaths = async () => {
  const [writing, work, series, guides] = await Promise.all([
    getCollection('writing', ({ data }) => isPublished(data)),
    getCollection('work', ({ data }) => !data.draft),
    getCollection('series', ({ data }) => isPublished(data)),
    getGuides(),
  ]);

  const cards: Array<{ slug: string; card: CardInput }> = [
    ...SITE_CARDS.map(({ id, ...card }) => ({ slug: id, card })),
    ...writing.map((p) => ({
      slug: `writing/${p.id}`,
      card: {
        title: p.data.title,
        eyebrow: ['Writing', p.data.kind].filter(Boolean).join(' / '),
      },
    })),
    ...work.map((w) => ({
      slug: `work/${w.id}`,
      card: {
        title: w.data.projectName ? `${w.data.company}: ${w.data.projectName}` : w.data.company,
        eyebrow: 'Work',
        subtitle: `${w.data.role} · ${w.data.period}`,
      },
    })),
    ...series.map((s) => ({
      slug: `series/${s.id}`,
      card: { title: s.data.title, eyebrow: 'Series' },
    })),
  ];

  return [
    ...cards.map(({ slug, card }) => ({ params: { slug }, props: { card } })),
    ...[...AI_CARDS, ...guideCards(guides)].map((ai) => ({ params: { slug: `ai/${ai.id}` }, props: { ai } })),
  ];
};

export const GET: APIRoute = async ({ props }) => {
  const png = props.ai ? await renderAiCard(props.ai as AiCard) : await renderCard(props.card as CardInput);
  return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } });
};
