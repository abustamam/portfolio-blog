// Sizes a company logo so a wide wordmark is not squeezed into a square.
// A mark no wider than WIDE_RATIO fills the square; a wider one gets a shorter, wider box
// at its own ratio, WIDE_HEIGHT_FACTOR of the square tall and at most MAX_SQUARES squares wide.
export const WIDE_RATIO = 1.6;
export const WIDE_HEIGHT_FACTOR = 0.45;
export const MAX_SQUARES = 2.4;

// The square each list draws its logos in, in px. Call sites and tests read these.
export const LOGO_SQUARE = {
	timeline: 32,
	consulting: 40,
	recent: 36,
	flagship: 48,
	caseStudy: 56,
} as const;

export function logoBox(
	logo: { width: number; height: number },
	square: number,
): { width: number; height: number; wide: boolean } {
	const r = logo.width / logo.height;
	if (r <= WIDE_RATIO) return { width: square, height: square, wide: false };
	const height = Math.round(square * WIDE_HEIGHT_FACTOR);
	const width = Math.min(Math.round(height * r), slotWidth(square));
	return { width, height, wide: true };
}

// The widest box logoBox can return for this square: the slot a list reserves for its logos.
export function slotWidth(square: number): number {
	return Math.round(square * MAX_SQUARES);
}
