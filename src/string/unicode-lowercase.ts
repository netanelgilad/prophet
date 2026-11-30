import { ExecutionBudgetError } from '../execution-context/analysis-failure';
import { lowercaseMappings, casedRanges, caseIgnorableRanges, maximumLowercaseExpansion } from './unicode-lowercase-data';

const maximumInputUnits = 65536;
const maximumOutputUnits = maximumInputUnits * maximumLowercaseExpansion;
function inRanges(point: number, ranges: ReadonlyArray<[number, number]>): boolean {
  let low = 0, high = ranges.length - 1;
  while (low <= high) {
    const middle = (low + high) >>> 1, range = ranges[middle];
    if (point < range[0]) high = middle - 1;
    else if (point > range[1]) low = middle + 1;
    else return true;
  }
  return false;
}
function mapping(point: number): string | undefined {
  let low = 0, high = lowercaseMappings.length - 1;
  while (low <= high) {
    const middle = (low + high) >>> 1, entry = lowercaseMappings[middle];
    if (point < entry[0]) high = middle - 1;
    else if (point > entry[0]) low = middle + 1;
    else return entry[1];
  }
  return undefined;
}

// Full default conversion for one concrete UTF-16 input. No locale tailoring or
// native casing backend. Context is computed from the original code points.
export function unicodeDefaultLowercase(text: string): string {
  if (text.length > maximumInputUnits) throw new ExecutionBudgetError('String.toLowerCase input exceeds 65536 UTF-16 units');
  const points: number[] = [];
  for (let index = 0; index < text.length; index++) {
    const first = text.charCodeAt(index), second = text.charCodeAt(index + 1);
    if (first >= 0xd800 && first <= 0xdbff && second >= 0xdc00 && second <= 0xdfff) {
      points.push(0x10000 + (first - 0xd800) * 0x400 + second - 0xdc00); index++;
    } else points.push(first);
  }
  // Each array has at most65536 entries. Two context passes avoid rescanning
  // long case-ignorable spans once per sigma. Ignorable takes precedence over
  // Cased when both properties apply (for example U+0345).
  const preceding: boolean[] = [], following: boolean[] = [];
  let cased = false;
  for (let index = 0; index < points.length; index++) {
    preceding[index] = cased;
    if (!inRanges(points[index], caseIgnorableRanges)) cased = inRanges(points[index], casedRanges);
  }
  cased = false;
  for (let index = points.length - 1; index >= 0; index--) {
    following[index] = cased;
    if (!inRanges(points[index], caseIgnorableRanges)) cased = inRanges(points[index], casedRanges);
  }
  const replacement = (index: number): string | undefined => points[index] === 0x03a3 && preceding[index] && !following[index]
    ? '\u03c2' : mapping(points[index]);
  let units = 0;
  for (let index = 0; index < points.length; index++) {
    const mapped = replacement(index);
    units += mapped === undefined ? points[index] > 0xffff ? 2 : 1 : mapped.length;
    if (units > maximumOutputUnits) throw new ExecutionBudgetError('String.toLowerCase output exceeds 131072 UTF-16 units');
  }
  // Output allocation follows its complete size check. Table lookup is bounded
  // by the fixed pinned table size; all input passes are linear in input units.
  const output: string[] = [];
  for (let index = 0; index < points.length; index++) {
    const mapped = replacement(index);
    output.push(mapped === undefined ? String.fromCodePoint(points[index]) : mapped);
  }
  return output.join('');
}
