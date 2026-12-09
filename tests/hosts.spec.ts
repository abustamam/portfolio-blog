import { test, expect } from '@playwright/test';
import { AI_ORIGIN, MAIN_ORIGIN, hrefFrom, isAiPath, originFor } from '../src/consts/hosts';

test.describe('hosts', () => {
  test('a path belongs to the AI host only on a whole-segment prefix match', () => {
    expect(isAiPath('/ai-guides')).toBe(true);
    expect(isAiPath('/ai-guides/')).toBe(true);
    expect(isAiPath('/ai-guides/prompt/')).toBe(true);
    expect(isAiPath('/consulting/contact/')).toBe(true);
    expect(isAiPath('/ai-guides-evil')).toBe(false);
    expect(isAiPath('/ai-cohort-1')).toBe(false);
    expect(isAiPath('/')).toBe(false);
    expect(isAiPath('/work/salty/')).toBe(false);
  });

  test('originFor gives the host a path is served on', () => {
    expect(originFor('/ai-training/')).toBe(AI_ORIGIN);
    expect(originFor('/writing/')).toBe(MAIN_ORIGIN);
    expect(AI_ORIGIN).toBe('https://ai.bustamam.tech');
    expect(MAIN_ORIGIN).toBe('https://bustamam.tech');
  });

  test('hrefFrom is root-relative on one host and absolute across hosts', () => {
    expect(hrefFrom('/', '/work')).toBe('/work');
    expect(hrefFrom('/ai-guides/prompt/', '/ai-training/')).toBe('/ai-training/');
    expect(hrefFrom('/', '/ai-guides/')).toBe('https://ai.bustamam.tech/ai-guides/');
    expect(hrefFrom('/ai-guides/prompt/', '/about')).toBe('https://bustamam.tech/about');
  });
});
