#!/usr/bin/env node
'use strict';
// Deterministic Unicode17 data transformation; no native normalization backend.
const fs=require('fs'), path=require('path'), crypto=require('crypto');
const root=path.resolve(__dirname,'..');
const manifest=JSON.parse(fs.readFileSync(path.join(root,'docs/unicode-normalization/sources.json'),'utf8'));
const directory=process.argv[2], output=process.argv[3]||path.join(root,'src/string/unicode-normalization-data.ts');
if(!directory||process.argv.length>4)throw new Error('Usage: node tools/generate-unicode-normalization.js <UCD-directory> [output-file]');
const read=name=>{const bytes=fs.readFileSync(path.join(directory,name)), expected=manifest[name];
 if(!expected||bytes.length!==expected.bytes||crypto.createHash('sha256').update(bytes).digest('hex')!==expected.sha256)throw new Error('Pinned Unicode input mismatch: '+name);
 return bytes.toString('utf8');};
const point=text=>{if(!/^[0-9A-F]{4,6}$/.test(text))throw new Error('Invalid Unicode code point: '+text);
 const cp=parseInt(text,16);if(cp>0x10ffff)throw new Error('Code point outside Unicode range');return cp;};
const units=cp=>cp>0xffff?2:1;
read('LICENSE.txt');read('NormalizationTest.txt');
const decomposition=new Map(), classes=new Map();let previous=-1,rangeStart;
for(const line of read('UnicodeData.txt').split(/\r?\n/)){
 if(!line)continue;const f=line.split(';');if(f.length!==15)throw new Error('UnicodeData must contain 15 fields');
 const cp=point(f[0]);if(cp<=previous)throw new Error('UnicodeData code points must increase');previous=cp;
 if(!/^\d+$/.test(f[3]))throw new Error('Invalid combining class');const ccc=Number(f[3]);if(ccc>255)throw new Error('Combining class outside byte range');
 // The pinned First/Last ranges have no decomposition and class0. Validate
 // rather than treating potentially nontrivial future range interiors as absent.
 if(f[1].endsWith(', First>')){if(rangeStart||ccc||f[5])throw new Error('Unsupported UCD range');rangeStart={cp,name:f[1].slice(0,-8)};continue;}
 if(f[1].endsWith(', Last>')){if(!rangeStart||rangeStart.name!==f[1].slice(0,-7)||ccc||f[5])throw new Error('Mismatched UCD range');rangeStart=undefined;continue;}
 if(rangeStart)throw new Error('Unclosed UCD range');
 if(ccc)classes.set(cp,ccc);
 if(f[5]){const words=f[5].split(' '),compatibility=words[0][0]==='<';
  if(compatibility){if(!/^<[a-zA-Z]+>$/.test(words.shift()))throw new Error('Invalid decomposition tag');}
  const values=words.map(point);if(!values.length)throw new Error('Empty decomposition');decomposition.set(cp,{compatibility,values});}
}
if(rangeStart)throw new Error('Unclosed UCD range');
const exclusions=new Set();
for(const line of read('CompositionExclusions.txt').split(/\r?\n/)){
 const body=line.split('#')[0].trim();if(!body)continue;const cp=point(body);
 if(exclusions.has(cp))throw new Error('Duplicate CompositionExclusion');exclusions.add(cp);
}
const fullExclusions=new Set();let previousFull=-1;
for(const line of read('DerivedNormalizationProps.txt').split(/\r?\n/)){
 const body=line.split('#')[0].trim();if(!body)continue;const f=body.split(';').map(x=>x.trim());if(f[1]!=='Full_Composition_Exclusion')continue;
 if(f.length!==2)throw new Error('Unexpected Full_Composition_Exclusion fields');const ends=f[0].split('..').map(point);
 if(ends.length>2||ends[0]<=previousFull||(ends.length===2&&ends[1]<ends[0]))throw new Error('Invalid full exclusion ranges');
 const end=ends[ends.length-1];for(let cp=ends[0];cp<=end;cp++)fullExclusions.add(cp);previousFull=end;
}
const derived=new Set(exclusions);
for(const [cp,d]of decomposition)if(!d.compatibility&&(d.values.length===1||(classes.get(d.values[0])||0)!==0))derived.add(cp);
if(derived.size!==fullExclusions.size||[...derived].some(cp=>!fullExclusions.has(cp)))throw new Error('Full exclusion derivation mismatch');
for(const cp of fullExclusions)if(!decomposition.has(cp)||decomposition.get(cp).compatibility)throw new Error('Excluded point has no canonical decomposition');
function flattened(compatibility){const memo=new Map(),active=new Set();
 const expand=cp=>{if(memo.has(cp))return memo.get(cp);if(active.has(cp))throw new Error('Decomposition cycle');
  if(cp>=0xac00&&cp<0xd7a4){const n=cp-0xac00, result=[0x1100+Math.floor(n/588),0x1161+Math.floor(n%588/28)];if(n%28)result.push(0x11a7+n%28);return result;}
  const d=decomposition.get(cp);if(!d||(!compatibility&&d.compatibility))return [cp];active.add(cp);
  const result=[];for(const child of d.values)result.push(...expand(child));active.delete(cp);memo.set(cp,result);return result;};
 for(const cp of decomposition.keys())expand(cp);
 for(const values of memo.values())for(const cp of values){const d=decomposition.get(cp);if((d&&(compatibility||!d.compatibility))||(cp>=0xac00&&cp<0xd7a4))throw new Error('Unresolved decomposition');}
 return [...memo].sort((a,b)=>a[0]-b[0]);}
const canonicalDecompositions=flattened(false),compatibilityDecompositions=flattened(true);
const maximum=rows=>Math.max(3,...rows.map(([cp,values])=>values.reduce((n,x)=>n+units(x),0)/units(cp)));
const maximumCanonicalExpansion=maximum(canonicalDecompositions),maximumCompatibilityExpansion=maximum(compatibilityDecompositions);
if(maximumCanonicalExpansion!==4||maximumCompatibilityExpansion!==18)throw new Error('Pinned expansion bound changed');
const compositionPairs=[],pairKeys=new Set();
for(const [cp,d]of decomposition)if(!d.compatibility&&!fullExclusions.has(cp)){
 if(d.values.length!==2||(classes.get(d.values[0])||0)!==0)throw new Error('Invalid primary composite');
 const key=d.values.join(',');if(pairKeys.has(key))throw new Error('Duplicate composition pair');pairKeys.add(key);compositionPairs.push([...d.values,cp]);}
compositionPairs.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
const combiningClasses=[...classes].sort((a,b)=>a[0]-b[0]);
let source='// Generated by tools/generate-unicode-normalization.js from pinned Unicode17.0.0.\n// Provenance and Unicode license: docs/unicode-normalization/. Do not edit by hand.\n';
source+='export const unicodeNormalizationVersion = "17.0.0";\n';
source+=`export const maximumCanonicalExpansion = ${maximumCanonicalExpansion};\nexport const maximumCompatibilityExpansion = ${maximumCompatibilityExpansion};\n`;
for(const [name,rows,type]of [['canonicalDecompositions',canonicalDecompositions,'[number, number[]]'],['compatibilityDecompositions',compatibilityDecompositions,'[number, number[]]'],['combiningClasses',combiningClasses,'[number, number]'],['compositionPairs',compositionPairs,'[number, number, number]']])source+=`export const ${name}: ReadonlyArray<${type}> = [\n${rows.map(row=>'  '+JSON.stringify(row)).join(',\n')}\n];\n`;
fs.writeFileSync(output,source);process.stdout.write(JSON.stringify({canonical:canonicalDecompositions.length,compatibility:compatibilityDecompositions.length,combiningClasses:combiningClasses.length,compositionPairs:compositionPairs.length,fullExclusions:fullExclusions.size,maximumCanonicalExpansion,maximumCompatibilityExpansion,sha256:crypto.createHash('sha256').update(source).digest('hex')},null,2)+'\n');
