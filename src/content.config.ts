import { defineCollection, z } from 'astro:content';
import { glob } from 'astro/loaders';

const writing = defineCollection({
	// Load Markdown and MDX files in the `src/content/writing/` directory.
	loader: glob({ base: './src/content/writing', pattern: '**/*.{md,mdx}' }),
	// Type-check frontmatter using a schema
	schema: ({ image }) =>
		z.object({
			title: z.string(),
			description: z.string(),
			// Transform string to Date object
			pubDate: z.coerce.date(),
			updatedDate: z.coerce.date().optional(),
			heroImage: image().optional(),
			audience: z.enum(['engineering', 'general']).default('engineering'), // /writing/ lists engineering first
			listed: z.boolean().default(true), // false: served at its URL, left out of the index, the feeds and the rows under posts
			series: z.string().optional(),
			seriesOrder: z.number().optional(),
			draft: z.boolean().optional(),
			// New Terminal Sharp fields
			dek: z.string().optional(),        // subtitle / pull quote
			tag: z.string().optional(),        // primary topic tag
			kind: z.string().optional(),       // Essay | Teardown | Case Study
			readMin: z.number().optional(),    // estimated reading time in minutes
			words: z.number().optional(),      // approximate word count
		}),
});

const series = defineCollection({
	loader: glob({ base: './src/content/series', pattern: '**/*.{md,mdx}' }),
	schema: ({ image }) =>
		z.object({
			title: z.string(),
			description: z.string(),
			heroImage: image().optional(),
			draft: z.boolean().optional(),
		}),
});

const work = defineCollection({
	loader: glob({ base: './src/content/work', pattern: '**/*.{md,mdx}' }),
	schema: ({ image }) =>
		z.object({
			// Core identity
			company:     z.string(),
			shortName:   z.string().optional(), // label for compact displays (the home career chart)
			projectName: z.string().optional(),
			role:        z.string(),
			type:        z.enum(['consulting', 'employment', 'project']),

			// Projects only: the live thing, linked from the metadata box.
			url: z.string().url().optional(),

			// Dates — store ISO strings, coerce to Date for sorting
			startDate: z.coerce.date(),
			endDate:   z.coerce.date().optional(), // omit = present
			period:    z.string(), // human-readable: "Aug 2023 – Present"

			// Employment-only
			location: z.string().optional(),

			// companyMission renders separately from body
			companyMission: z.string().optional(),

			// Skills
			skills: z.array(z.string()).default([]),

			// Branding
			logo:     image().optional(),
			// Optional second picture for dark mode; same viewBox as `logo`, so the box does not move.
			logoDark: image().optional(),

			// Badges
			badges: z.array(z.enum(['acquired', 'zeroToOne'])).default([]),

			// Multi-role (employment only)
			additionalRoles: z
				.array(z.object({
					role:        z.string(),
					period:      z.string(),
					description: z.string(),
				}))
				.optional(),

			// Index placement. `flagship` entries get the case-study layout and lead
			// /work/; `recent` entries form the "recent engagements" row; everything
			// else goes in the compact timeline.
			flagship: z.boolean().default(false),
			recent:   z.boolean().default(false),

			// One-line summary for compact listings (recent engagements row).
			summary: z.string().optional(),

			// Case-study fields (flagship entries). The Markdown body is "What I did".
			problem: z.string().optional(),
			outcome: z.string().optional(),

			// Client quote. Leave unset until the quote is approved for publishing;
			// nothing renders when it is absent.
			quote: z
				.object({
					text:  z.string().min(1),
					name:  z.string().min(1),
					title: z.string().min(1),
				})
				.optional(),

			// Outcome figures. Any figure that comes from a third party must carry
			// `source` (a URL) so the page can link it next to the number.
			metrics: z
				.array(z.object({
					label:       z.string(),
					value:       z.string(),
					source:      z.string().url().optional(),
					sourceLabel: z.string().optional(),
				}))
				.optional(),

			// Display controls
			order:    z.number().optional(),
			featured: z.boolean().default(false),
			draft:    z.boolean().default(false),
		}),
});

// Free AI guides at /ai-guides/<id>/. One MDX file per guide: the hub, the
// "more free guides" list, the sitemap and the social cards all come from
// this collection, so adding a guide needs no other edit.
const guides = defineCollection({
	loader: glob({ base: './src/content/guides', pattern: '**/*.mdx' }),
	schema: z.object({
		title: z.string(),
		description: z.string(), // meta description and the one line on the hub card
		lead: z.string(), // the paragraph under the page title
		group: z.enum(['start', 'guides', 'reference']).default('guides'), // which hub list: start from zero, guides, or look something up
		step: z.number(), // order on the hub; non-integers slot between guides (4.5)
		minutes: z.number().positive(), // reading time shown on the hub and the page
		tool: z.string().optional(), // name of the interactive tool on the page, e.g. "Scrubber"
		cardSubtitle: z.string().optional(), // social card subtitle; defaults to minutes and tool
		ctaLine: z.string().optional(), // the line above the call to action
		// The day the guide's advice was last reviewed, shown under the title as "Last updated".
		// Required: a guide cannot publish without it. Bump it whenever the prose or the
		// facts it renders change (tests/ai-guides.spec.ts fails if a "Last checked" date
		// on the page is newer than this). A string or a YAML date only: a bare
		// `updatedDate:` (null) or a number would otherwise coerce to 1970.
		updatedDate: z.union([z.string(), z.date()]).pipe(z.coerce.date()),
		draft: z.boolean().optional(),
	}),
});

export const collections = { writing, series, work, guides };
