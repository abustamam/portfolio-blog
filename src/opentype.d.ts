// opentype.js ships no type declarations. This declares only the surface the
// social-card and wordmark code uses.
declare module 'opentype.js' {
  namespace opentype {
    interface Glyph {
      advanceWidth?: number;
      yMax?: number;
      getPath(x: number, y: number, fontSize: number): Path;
    }
    interface Path {
      toPathData(decimalPlaces?: number): string;
      getBoundingBox(): { x1: number; y1: number; x2: number; y2: number };
    }
    interface Font {
      unitsPerEm: number;
      tables: { os2?: { sCapHeight?: number } };
      charToGlyph(char: string): Glyph;
      getKerningValue(left: Glyph, right: Glyph): number;
      getPath(text: string, x: number, y: number, fontSize: number): Path;
    }
    function parse(buffer: ArrayBuffer): Font;
  }
  export default opentype;
}
