import { describe, expect, test } from 'bun:test';
import { HOME_FIGURES } from '../src/consts/homeFigures';
import { padRows, runCommandLine, splitRow } from '../src/components/terminal/terminal-commands';
import { expandRows } from '../src/components/terminal/terminal-pager';
import type { SiteTerminalData } from '../src/components/terminal/terminal-types';

const data: SiteTerminalData = {
  blog: [],
  series: [],
  work: [
    { id: 'edvo', company: 'Edvo', role: 'Founding Engineer', period: '', flagship: true, order: 1, skills: ['React'] },
  ],
};
const run = (line: string) => runCommandLine(line, { cwd: '~' }, data);

describe('terminal results command', () => {
  // protects=results prints one row per HOME_FIGURES entry, in order, value then label, each linked to /work/<entry>/;
  // fails_when=a figure is dropped or reordered, a row loses its value or label, or an href is not parallel to its row;
  // no_claim=does not check how a renderer draws the row or that the case-study page exists
  test('prints one linked row per home figure, in order', () => {
    const r = run('results');
    expect(r.lines).toHaveLength(HOME_FIGURES.length);
    expect(r.hrefs).toEqual(HOME_FIGURES.map((f) => `/work/${f.entry}/`));
    HOME_FIGURES.forEach((f, i) => {
      expect(splitRow(r.lines[i])).toEqual([f.value, f.label]);
    });
  });

  // protects=results prints the three figures in the order edvo, salty, salty-ai with the values the home band shows;
  // fails_when=the order changes, the salty row is not 60% → 90%, or a $150M row returns;
  // no_claim=does not check the home page's Results band (tests/home.spec.ts does)
  test('prints the quote success row second and no $150M row', () => {
    const r = run('results');
    expect(r.hrefs).toEqual(['/work/edvo/', '/work/salty/', '/work/salty-ai/']);
    expect(splitRow(r.lines[0])?.[0]).toBe('1,000 ms → under 100 ms');
    expect(splitRow(r.lines[1])?.[0]).toBe('60% → 90%');
    expect(splitRow(r.lines[2])?.[0]).toBe('81 → 0');
    expect(r.lines.join('\n')).not.toContain('$150M');
  });

  // protects=two-column rows are tab-separated cells with no space padding, so no renderer can wrap mid-row;
  // fails_when=padRows pads with spaces again, or a row is not exactly left, one tab, right;
  // no_claim=does not check the widths a browser lays the cells out at
  test('padRows emits one tab per row and no padding', () => {
    expect(padRows([['a', 'x'], ['longer', 'y']])).toEqual(['a\tx', 'longer\ty']);
    expect(run('work').lines).toEqual(['Edvo\tFounding Engineer  /work/edvo/']);
  });

  // protects=the pager, which measures in characters, still gets aligned text from tab rows, and prose is left alone;
  // fails_when=expandRows leaves a tab in a row, pads to the wrong width, or touches a multi-line block;
  // no_claim=does not check pager paging or keys
  test('the pager expands rows to padded text', () => {
    expect(expandRows(['a\tx', 'longer\ty', 'plain', 'code\n\twith tab'])).toEqual([
      'a       x',
      'longer  y',
      'plain',
      'code\n\twith tab',
    ]);
  });
});
