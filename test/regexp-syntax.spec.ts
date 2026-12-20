import {execFileSync} from 'child_process';
import {readdirSync} from 'fs';
import {join} from 'path';
import {loadTest262,runTest262Variant,test262Root,variantsFor} from './test262/runner';
import {evaluateCode,nodeInitialExecutionContext,hasExecutionBoundary} from '../src';
import {setVariablesInScope} from '../src/execution-context/ExecutionContext';
import {Any,Undefined} from '../src/types';
import {ESString} from '../src/string/String';
import {assertPinnedNode} from './commonjs/oracle';

beforeAll(assertPinnedNode);
function run(source:string,inputs:{[name:string]:Any}={}){return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,inputs));}
function normal(source:string,inputs:{[name:string]:Any}={}){const [done,context]=run(source,inputs);expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);return context;}
function native(pattern:string,flags:string){return JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,['--no-global-search-paths','-e',`try{new RegExp(${JSON.stringify(pattern)},${JSON.stringify(flags)});process.stdout.write('"valid"');}catch(e){process.stdout.write(JSON.stringify(e.name));}`],{encoding:'utf8',timeout:10000,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}}));}
for(const flags of ['','d','g','i','m','s','u','v','y','dgimsuy','dgimsvy'])test('all supported syntax flags construct: '+flags,()=>{
 expect(native('a',flags)).toBe('valid');const context=normal('const r=new RegExp(pattern,flags);const proof=r.lastIndex===0;',{pattern:ESString('a'),flags:ESString(flags)});expect(context.value.scope.proof).toMatchObject({value:true});expect((context.value.scope.r as any).regexpData).toEqual({originalSource:'a',originalFlags:flags});
});
for(const pair of [['[',''],['??',''],['[z-a]',''],['\\8','u'],['a','ii'],['a','q'],['a','uv'],['a','iiiiiiiii']])test('established malformed syntax gives guest SyntaxError: '+pair.join('/'),()=>{
 expect(native(pair[0],pair[1])).toBe('SyntaxError');const context=normal(`let name='',message='';try{new RegExp(pattern,flags);}catch(e){name=e.name;message=e.message;}const proof=name==='SyntaxError';const uncertain=message==='Invalid regular expression';`,{pattern:ESString(pair[0]),flags:ESString(pair[1])});expect(context.value.scope.proof).toMatchObject({value:true});expect(context.value.scope.uncertain).toMatchObject({value:undefined});
});
for(const pattern of ['(?<=a)a','(a)\\2','\\p{Script=Tai_Yo}','[a&&a]'])test('valid unsupported matching syntax constructs separately from execution: '+pattern,()=>{
 const flags=pattern.indexOf('\\p')===0?'u':pattern==='[a&&a]'?'v':'';expect(native(pattern,flags)).toBe('valid');const context=normal('const r=new RegExp(pattern,flags);',{pattern:ESString(pattern),flags:ESString(flags)});const [done]=evaluateCode('r.test("aa");',context);expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});
});
for(const pattern of ['a'.repeat(512),'('.repeat(32)+'a'+')'.repeat(32)])test('constructor admits exact syntax bounds '+pattern.length,()=>{normal('const r=new RegExp(pattern);',{pattern:ESString(pattern)});});
for(const pattern of ['a'.repeat(513),'('.repeat(33)+'a'+')'.repeat(33),'['.repeat(33)+'a'+']'.repeat(33)])test('constructor resource rejection stays analysis-only '+pattern.length,()=>{
 const flags=pattern[0]==='['?'v':'';const [done]=run(`new RegExp(pattern,flags);`,{pattern:ESString(pattern),flags:ESString(flags)});expect(done).toMatchObject({type:'ExecutionBoundary',kind:'budget'});
});
for(const pair of [['[[](?<n>a)|(?<n>b)',''],['[[](?<n>a)(?<n>b)',''],['[[a]--[b]](?<n>a)|(?<n>b)','v'],['(?<a>x)|(?<\\u0061>y)','u'],['[\\q{a|b}](?<n>a)|(?<n>b)','v'],['(?<a>x)(?<b>y)','']])test('multiple potential named captures stop before recursive validator path: '+pair.join('/'),()=>{
 expect(['valid','SyntaxError']).toContain(native(pair[0],pair[1]));const [done]=run('new RegExp(pattern,flags);',{pattern:ESString(pair[0]),flags:ESString(pair[1])});expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});
});
for(const pair of [['[[](?<n>a)',''],['(?<=a)b',''],['(?<!a)b',''],['\\(\\?<x>a',''],['[\\q{a|b}](?<n>a)','v']])test('raw admission accepts bounded single-name and lookbehind cases: '+pair.join('/'),()=>{
 expect(native(pair[0],pair[1])).toBe('valid');normal('const r=new RegExp(pattern,flags);',{pattern:ESString(pair[0]),flags:ESString(pair[1])});
});
for(const pattern of [ESString(),ESString('a'.repeat(513))])test('invalid flags win after conversion even when pattern is unknown or oversized',()=>{
 const context=normal(`let trace='',caught='';try{new RegExp(pattern,{toString:function(){trace='flags';return 'bad';}});}catch(e){caught=e.name;}const proof=trace==='flags'&&caught==='SyntaxError';`,{pattern});expect(context.value.scope.proof).toMatchObject({value:true});
});

for(const pattern of ['()'.repeat(33),'\\('.repeat(33),'['+'('.repeat(33)+']'])test('conservative opening-marker guard stops shallow literal syntax '+pattern.length,()=>{
 expect(native(pattern,'')).toBe('valid');const [done]=run('new RegExp(pattern);',{pattern:ESString(pattern)});expect(done).toMatchObject({type:'ExecutionBoundary',kind:'budget'});
});
test('raw potential-name guard conservatively stops named-looking class text',()=>{
 const pattern='[(?<a>)(?<b>)]';expect(native(pattern,'')).toBe('valid');const [done]=run('new RegExp(pattern);',{pattern:ESString(pattern)});expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});
});
for(const flags of ['','u','v'])test('native huge quantifier divergence remains unsupported '+flags,()=>{
 const pattern='a{2147483648,2147483647}';expect(native(pattern,flags)).toBe('valid');const [done]=run('new RegExp(pattern,flags);',{pattern:ESString(pattern),flags:ESString(flags)});expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});
});
for(const pattern of ['2147483648','a{0002147483648}'])test('raw decimal guard conservatively stops literal or leading-zero runs '+pattern,()=>{
 expect(native(pattern,'')).toBe('valid');const [done]=run('new RegExp(pattern);',{pattern:ESString(pattern)});expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});
});
test('in-range decimal values and leading zeros admit validation before invalid flags precedence',()=>{
 expect(native('a{999999999}','')).toBe('valid');normal('const r=new RegExp("a{999999999}");const leading=new RegExp("a{0000000001}");const limit=new RegExp("2147483647");');
 const context=normal(`let caught='';try{new RegExp('a{2147483648,2147483647}','ii');}catch(e){caught=e.name;}const proof=caught==='SyntaxError';`);expect(context.value.scope.proof).toMatchObject({value:true});
});

test('whole constructor-family Test262 candidates retain every observed frontier',()=>{
 const files=readdirSync(join(test262Root,'test/built-ins/RegExp')).filter(name=>/^(S15\.10\.[34]\.1_|15\.10\.4\.1-|from-regexp|call_with_|proto-from-ctor)/.test(name)||['duplicate-flags.js','valid-flags-y.js'].includes(name)).sort();
 const results:Array<{file:string;variant:string;error:string}>=[];
 for(const name of files){const file=loadTest262('built-ins/RegExp/'+name);let variants;try{variants=variantsFor(file);}catch(error){results.push({file:name,variant:'metadata',error:String(error)});continue;}for(const variant of variants){let error='';try{runTest262Variant(file,variant);}catch(failure){error=String(failure);}results.push({file:name,variant,error});}}
 const literal='language/literals/regexp/S7.8.5_A4.1.js';for(const variant of variantsFor(loadTest262(literal))){let error='';try{runTest262Variant(loadTest262(literal),variant);}catch(failure){error=String(failure);}results.push({file:literal,variant,error});}
 const active=["15.10.4.1-2.js", "15.10.4.1-3.js", "15.10.4.1-4.js", "S15.10.3.1_A1_T1.js", "S15.10.3.1_A1_T2.js", "S15.10.3.1_A1_T3.js", "S15.10.3.1_A1_T4.js", "S15.10.3.1_A1_T5.js", "S15.10.3.1_A2_T1.js", "S15.10.3.1_A2_T2.js", "S15.10.4.1_A2_T2.js", "S15.10.4.1_A5_T1.js", "S15.10.4.1_A5_T3.js", "S15.10.4.1_A5_T4.js", "S15.10.4.1_A5_T6.js", "S15.10.4.1_A5_T7.js", "S15.10.4.1_A5_T8.js", "S15.10.4.1_A5_T9.js", "S15.10.4.1_A8_T12.js", "S15.10.4.1_A8_T13.js", "S15.10.4.1_A8_T6.js", "S15.10.4.1_A8_T7.js", "S15.10.4.1_A8_T8.js", "S15.10.4.1_A9_T1.js", "S15.10.4.1_A9_T2.js", "S15.10.4.1_A9_T3.js", "call_with_regexp_not_same_constructor.js", "duplicate-flags.js", "valid-flags-y.js", "language/literals/regexp/S7.8.5_A4.1.js"];
 console.log('P058_REGEXP_CONSTRUCTORS',JSON.stringify(results));expect(files).toHaveLength(68);for(const result of results){if(active.includes(result.file))expect(result.error).toBe('');else expect(result.error).not.toBe('');}
});
