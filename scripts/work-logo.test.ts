import { describe, expect, it } from "bun:test";
import { LOGO_SQUARE, MAX_SQUARES, WIDE_HEIGHT_FACTOR, WIDE_RATIO, logoBox, slotWidth } from "../src/lib/work-logo";

// protects=the work pages size a wide wordmark at its own ratio instead of squeezing it into a square;
// fails_when=a ratio of 1.6 or less stops returning the square, a wide logo's height is not 0.45 of the square, its width is not height x ratio, or the 2.4-square cap is dropped;
// no_claim=does not render a page or read a real logo file
describe("logoBox", () => {
	const of = (width: number, height: number, square: number) => logoBox({ width, height }, square);

	it("returns the square for ratio 1.0", () => {
		expect(of(100, 100, 32)).toEqual({ width: 32, height: 32, wide: false });
	});
	it("returns the square at the 1.6 boundary", () => {
		expect(of(160, 100, 32)).toEqual({ width: 32, height: 32, wide: false });
	});
	it("shrinks height and keeps the ratio for ratio 4.0 at square 32", () => {
		expect(of(400, 100, 32)).toEqual({ width: 56, height: 14, wide: true });
	});
	it("caps the width at 2.4 squares for ratio 12 at square 32", () => {
		expect(of(1200, 100, 32)).toEqual({ width: 77, height: 14, wide: true });
		expect(slotWidth(32)).toBe(77);
	});
	it("derives the box from the named constants", () => {
		expect(of(WIDE_RATIO * 100 + 1, 100, 100).height).toBe(Math.round(100 * WIDE_HEIGHT_FACTOR));
		expect(slotWidth(100)).toBe(Math.round(100 * MAX_SQUARES));
		expect(slotWidth(LOGO_SQUARE.timeline)).toBe(77);
	});
});
