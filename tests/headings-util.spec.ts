import { test, expect } from '@playwright/test';
import { h2Headings } from '../src/utils/headings';

const one = (inner: string, attrs = ' id="s"') => h2Headings(`<h2${attrs}>${inner}</h2>`)[0]?.text;

test.describe('h2Headings', () => {
  test('decodes &amp; to &', () => {
    expect(one('Q &amp; A')).toBe('Q & A');
  });

  test('decodes decimal and hex numeric entities to curly quotes', () => {
    expect(one('&#8220;x&#x201D;')).toBe('“x”');
  });

  test('decodes exactly once: &amp;lt; becomes &lt;', () => {
    expect(one('&amp;lt;')).toBe('&lt;');
  });

  test('a > inside a quoted attribute does not end the tag', () => {
    expect(one('<a href="https://example.com" title="a > b">Use a &gt; b</a>')).toBe('Use a > b');
    expect(one('<a href=\'https://example.com\' title=\'a > b\'>Use a &gt; b</a>')).toBe('Use a > b');
  });

  test('strips nested <code> and keeps its text', () => {
    expect(one('Use <code>git push</code> safely')).toBe('Use git push safely');
  });

  test('skips an h2 without an id', () => {
    const out = h2Headings('<h2>No id</h2><h2 id="a">A</h2>');
    expect(out).toEqual([{ depth: 2, slug: 'a', text: 'A' }]);
  });

  test('reads ids written with single quotes', () => {
    expect(h2Headings(`<h2 id='x-y' class='c'>X</h2>`)).toEqual([{ depth: 2, slug: 'x-y', text: 'X' }]);
  });

  test('a > inside a quoted attribute of the h2 itself does not end its opening tag', () => {
    expect(h2Headings('<h2 data-x="a > b" id="s">T</h2>')).toEqual([{ depth: 2, slug: 's', text: 'T' }]);
  });
});
