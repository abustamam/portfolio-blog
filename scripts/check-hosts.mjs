#!/usr/bin/env node
// Fails when the AI-host path prefixes in nginx.conf differ from
// src/consts/hosts.ts. Usage: node scripts/check-hosts.mjs [nginx.conf] [hosts.ts]
import { readFileSync } from 'node:fs';

const confPath = process.argv[2] ?? 'nginx.conf';
const sourcePath = process.argv[3] ?? 'src/consts/hosts.ts';
const conf = readFileSync(confPath, 'utf8');
const source = readFileSync(sourcePath, 'utf8');

const list = source.match(/export const AI_PREFIXES = \[([^\]]*)\]/);
if (!list) {
  console.error(`check-hosts: could not read AI_PREFIXES from ${sourcePath}`);
  process.exit(2);
}
// Every string literal in the array must be a single-segment prefix like '/ai-guides'.
// An entry in any other shape is an error, never skipped.
const body = list[1].replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
const literals = [...body.matchAll(/(['"`])(.*?)\1/g)].map((m) => m[2]);
const malformed = literals.filter((s) => !/^\/[a-z0-9-]+$/.test(s));
// Whatever is left once the literals are removed must be commas and whitespace: a spread, an identifier or a call is a non-literal element.
const leftover = body.replace(/(['"`])(.*?)\1/g, '').split(',').map((s) => s.trim()).filter(Boolean);
malformed.push(...leftover);
if (literals.length === 0 || malformed.length > 0) {
  console.error(`check-hosts: AI_PREFIXES in ${sourcePath} must be a list of single-segment paths like '/ai-guides'; cannot use: ${malformed.join(', ') || '(empty list)'}`);
  process.exit(2);
}
const expected = literals.map((s) => s.slice(1)).sort();

// Only marked locations are compared: the marked regex must stay the only place the AI host serves page prefixes.
// Each regex location that directly follows a "# hosts:ai-prefixes" marker.
const marked = [...conf.matchAll(/# hosts:ai-prefixes\n\s*location ~ \^\/\(([^)]*)\)\(\/\|\$\) \{/g)];
const markers = conf.split('# hosts:ai-prefixes').length - 1;
const failures = [];
if (markers === 0) failures.push(`${confPath} has no "# hosts:ai-prefixes" marker`);
if (marked.length !== markers) failures.push(`${markers} marker(s) but ${marked.length} matching location line(s) under them`);
for (const m of marked) {
  const got = m[1].split('|').sort();
  if (got.join(',') !== expected.join(',')) {
    failures.push(`nginx has (${got.join('|')}), hosts.ts has (${expected.join('|')})`);
  }
}
if (failures.length > 0) {
  console.error('check-hosts FAILED:');
  for (const f of failures) console.error(`- ${f}`);
  process.exit(1);
}
console.log(`check-hosts passed: ${marked.length} nginx location(s) match ${expected.length} prefixes in hosts.ts`);
