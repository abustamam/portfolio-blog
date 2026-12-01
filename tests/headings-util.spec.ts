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

  test('reads the id attribute, not data-id or id= inside another value', () => {
    expect(h2Headings('<h2 data-id="wrong" id="right">T</h2>')[0]?.slug).toBe('right');
    expect(h2Headings('<h2 title="x id=&quot;no&quot;" id="yes">T</h2>')[0]?.slug).toBe('yes');
  });

  test('decodes entities in the slug so it matches the DOM id', () => {
    expect(h2Headings('<h2 id="q&amp;a">Q</h2>')[0]?.slug).toBe('q&a');
  });

  test('ignores commented-out headings and comment text', () => {
    expect(h2Headings('<!-- <h2 id="draft">Draft</h2> --><h2 id="a">A</h2>')).toEqual([{ depth: 2, slug: 'a', text: 'A' }]);
    expect(one('Hello<!-- a > b --> world')).toBe('Hello world');
  });

  test('leaves unknown and inherited-property names alone', () => {
    expect(one('&constructor; &toString; &bogus;')).toBe('&constructor; &toString; &bogus;');
  });

  test('leaves an out-of-range code point as written instead of throwing', () => {
    expect(one('a&#1114112;b')).toBe('a&#1114112;b');
  });
});
