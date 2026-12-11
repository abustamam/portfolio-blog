// Sizes a company logo so a wide wordmark is not squeezed into a square.
// A mark no wider than 1.6:1 fills the square; a wider one gets a shorter, wider box
// at its own ratio, capped at 2.4 squares wide.
export const WIDE_RATIO = 1.6;

export function logoBox(
	logo: { width: number; height: number },
	square: number,
): { width: number; height: number; wide: boolean } {
	const r = logo.width / logo.height;
	if (r <= WIDE_RATIO) return { width: square, height: square, wide: false };
	const height = Math.round(square * 0.45);
	const width = Math.min(Math.round(height * r), slotWidth(square));
	return { width, height, wide: true };
}

// The widest box logoBox can return for this square: the slot a list reserves for its logos.
export function slotWidth(square: number): number {
	return Math.round(square * 2.4);
}
