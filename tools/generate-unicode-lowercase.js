#!/usr/bin/env node
'use strict';
// Deterministic UCD transformation, not a native casing backend.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'docs/unicode-lowercase/sources.json'), 'utf8'));
const sourceDirectory = process.argv[2];
if (!sourceDirectory || process.argv.length > 5) throw new Error('Usage: node tools/generate-unicode-lowercase.js <UCD-directory> [lowercase-output] [uppercase-output]');
const output = process.argv[3] || path.join(root, 'src/string/unicode-lowercase-data.ts');
const upperOutput = process.argv[4];
const read = name => {
  const data = fs.readFileSync(path.join(sourceDirectory, name));
  const expected = manifest[name];
  if (!expected || data.length !== expected.bytes || crypto.createHash('sha256').update(data).digest('hex') !== expected.sha256)
    throw new Error('Pinned Unicode input mismatch: ' + name);
  return data.toString('utf8');
};
const codePoint = value => {
  if (!/^[0-9A-F]{4,6}$/i.test(value)) throw new Error('Invalid UCD code point: ' + value);
  const result = parseInt(value, 16);
  if (result > 0x10ffff) throw new Error('UCD code point outside Unicode range');
  return result;
};
const points = value => value ? value.split(/\s+/).map(codePoint) : [];
const utf16Length = point => point > 0xffff ? 2 : 1;
read('LICENSE.txt');
const mappings = new Map(), uppercase = new Map();
let previous = -1;
for (const line of read('UnicodeData.txt').split(/\r?\n/)) {
  if (!line) continue;
  const fields = line.split(';');
  if (fields.length !== 15) throw new Error('UnicodeData must contain exactly 15 fields');
  const point = codePoint(fields[0]);
  if (point <= previous) throw new Error('UnicodeData must have strictly ordered code points');
  previous = point;
  if (fields[12]) uppercase.set(point, [codePoint(fields[12])]);
  if (fields[13]) mappings.set(point, [codePoint(fields[13])]);
}
let finalSigma = 0;
for (const line of read('SpecialCasing.txt').split(/\r?\n/)) {
  const body = line.split('#')[0].trim();
  if (!body) continue;
  const fields = body.split(';').map(field => field.trim());
  if (fields.length === 6 && fields[5] === '') fields.pop();
  if (fields.length !== 5) throw new Error('Unexpected SpecialCasing fields');
  const point = codePoint(fields[0]), lower = points(fields[1]);
  const upper = points(fields[3]);
  points(fields[2]);
  const conditions = fields[4] ? fields[4].split(/\s+/) : [];
  if (!conditions.length) {
    mappings.set(point, lower);
    uppercase.set(point, upper);
  } else if (conditions.some(condition => ['tr', 'az', 'lt'].includes(condition))) {
    // Locale tailoring is deliberately excluded from default conversion.
  } else if (conditions.length === 1 && conditions[0] === 'Final_Sigma' &&
      point === 0x03a3 && lower.length === 1 && lower[0] === 0x03c2 && upper.length === 1 && upper[0] === point) finalSigma++;
  else throw new Error('Unexpected language-insensitive SpecialCasing condition: ' + fields[4]);
}
if (finalSigma !== 1) throw new Error('Expected exactly one Final_Sigma mapping');
const ranges = { Cased: [], Case_Ignorable: [] };
for (const line of read('DerivedCoreProperties.txt').split(/\r?\n/)) {
  const body = line.split('#')[0].trim();
  if (!body) continue;
  const fields = body.split(';').map(field => field.trim());
  if (!(fields[1] in ranges)) continue;
  if (fields.length !== 2) throw new Error('Unexpected binary property record');
  const endpoints = fields[0].split('..').map(codePoint);
  if (endpoints.length > 2 || endpoints[0] > endpoints[endpoints.length - 1]) throw new Error('Invalid UCD range');
  ranges[fields[1]].push([endpoints[0], endpoints[endpoints.length - 1]]);
}
for (const name of Object.keys(ranges)) {
  const merged = [];
  for (const range of ranges[name].sort((a, b) => a[0] - b[0])) {
    const last = merged[merged.length - 1];
    if (last && range[0] <= last[1]) throw new Error('Overlapping binary property ranges');
    if (last && range[0] === last[1] + 1) last[1] = range[1];
    else merged.push(range.slice());
  }
  if (!merged.length) throw new Error('Missing property ' + name);
  ranges[name] = merged;
}
function mappingRows(table, expansion) {
  const result = [];
  let maximum = 1;
  for (const [point, replacement] of Array.from(table.entries()).sort((a, b) => a[0] - b[0])) {
    const replacementUnits = replacement.reduce((total, item) => total + utf16Length(item), 0);
    maximum = Math.max(maximum, Math.ceil(replacementUnits / utf16Length(point)));
    const text = String.fromCodePoint(...replacement);
    if (text !== String.fromCodePoint(point)) result.push([point, text]);
  }
  if (maximum !== expansion) throw new Error('Output budget requires review: unexpected expansion ' + maximum);
  return result;
}
const maximumExpansion = 2;
const lowerRows = mappingRows(mappings, maximumExpansion);
const rows = (name, type, values) => 'export const ' + name + ': ReadonlyArray<' + type + '> = [\n' +
  values.map(value => '  ' + JSON.stringify(value) + ',').join('\n') + '\n];\n';
const header = '// Generated by tools/generate-unicode-lowercase.js from pinned Unicode 17.0.0.\n' +
  '// Unicode data license and source hashes: docs/unicode-lowercase/. Do not edit.\n';
const generated = header +
  'export const unicodeLowercaseVersion = "17.0.0";\nexport const maximumLowercaseExpansion = 2;\n' +
  rows('lowercaseMappings', '[number, string]', lowerRows) +
  rows('casedRanges', '[number, number]', ranges.Cased) +
  rows('caseIgnorableRanges', '[number, number]', ranges.Case_Ignorable);
fs.writeFileSync(output, generated);
process.stdout.write(JSON.stringify({ mappings: lowerRows.length, casedRanges: ranges.Cased.length,
  caseIgnorableRanges: ranges.Case_Ignorable.length, maximumExpansion,
  sha256: crypto.createHash('sha256').update(generated).digest('hex') }) + '\n');
if (upperOutput) {
  const upperRows = mappingRows(uppercase, 3);
  const generatedUpper = header +
    'export const unicodeUppercaseVersion = "17.0.0";\nexport const maximumUppercaseExpansion = 3;\n' +
    rows('uppercaseMappings', '[number, string]', upperRows);
  fs.writeFileSync(upperOutput, generatedUpper);
  process.stdout.write(JSON.stringify({ mappings: upperRows.length, maximumExpansion: 3,
    sha256: crypto.createHash('sha256').update(generatedUpper).digest('hex') }) + '\n');
}
