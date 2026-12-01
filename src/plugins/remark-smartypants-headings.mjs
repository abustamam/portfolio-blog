// Replaces Astro's built-in smartypants pass (markdown.smartypants is false in
// astro.config.mjs) so a heading that starts with a quote gets an opening quote.
//
// Why: remark-smartypants joins every text node in the document into one string
// and curls quotes over the whole string. It inserts a fake space before each
// paragraph so a quote at the start of a paragraph reads as an opening quote,
// but it does not do that for headings. A heading's text is then glued to the
// end of the previous block ("...cost." + "\"Thinking\" ..."), the quote follows
// a non-space character, and it is curled as a closing quote.
//
// Fix: run the stock plugin unchanged, with headings temporarily typed as
// paragraphs so it treats them as block starts too.
import remarkSmartypants from 'remark-smartypants';
import { visit } from 'unist-util-visit';

export default function remarkSmartypantsHeadings(options) {
	const stock = remarkSmartypants(options);
	return (tree, file) => {
		const headings = [];
		visit(tree, 'heading', (node) => {
			headings.push(node);
		});
		for (const h of headings) h.type = 'paragraph';
		// The stock transformer is synchronous and returns nothing. Not returning
		// its value keeps this plugin's type a plain RemarkPlugin for astro check.
		try {
			stock(tree, file);
		} finally {
			for (const h of headings) h.type = 'heading';
		}
	};
}
