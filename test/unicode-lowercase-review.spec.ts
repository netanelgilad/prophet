import {execFileSync} from 'child_process';
import {createHash} from 'crypto';
import {evaluateCode,nodeInitialExecutionContext,isForkedCompletion,hasExecutionBoundary} from '../src';
import {setVariablesInScope} from '../src/execution-context/ExecutionContext';
import {ESString} from '../src/string/String';
import {ESBoolean} from '../src/boolean/ESBoolean';
import {Any,Undefined} from '../src/types';
import {assertPinnedNode} from './commonjs/oracle';
beforeAll(assertPinnedNode);
const node=()=>process.env.PROPHET_NODE_BINARY||process.execPath;
function run(source:string,inputs:{[name:string]:Any}={}) {
 return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,inputs));
}
function lower(input:string):string {
 const [completion,context]=run('const original=input;const answer=input.toLowerCase();const unchanged=input===original;',{input:ESString(input)});
 expect(hasExecutionBoundary(completion)).toBe(false);expect(completion).toBe(Undefined);
 expect(context.value.scope.unchanged).toMatchObject({value:true});return (context.value.scope.answer as ReturnType<typeof ESString>).value as string;
}
const contexts:Array<[string,string]>=[
 ['\u0345Σ','\u0345σ'],['AΣ\u0345','aς\u0345'],['AΣ\u0345B','aσ\u0345b'],['A\u0345Σ','a\u0345ς'],
 ['AΣ\u180eB','aσ\u180eb'],['A\u180eΣ','a\u180eς'],['AΣ\u200dB','aσ\u200db'],['AΣ\ud800','aς\ud800'],
 ['A\ud800Σ','a\ud800σ'],['𝔄Σ','𝔄ς'],['AΣ𐐀','aσ𐐨'],['ΣΣ','σς'],['AΣΣ','aσς'],
 ['Iİ\u0307','ii\u0307\u0307'],['\u212a\u212b\u1e9e','kåß'],['\udc00\ud800𐐀\ud800','\udc00\ud800𐐨\ud800'],
 ['\u0378\u0000\u{10ffff}','\u0378\u0000\u{10ffff}']
];
test('review pinned Node verifies contextual expectations before VM comparison',()=>{
 const output=execFileSync(node(),['-e',`process.stdout.write(JSON.stringify(${JSON.stringify(contexts.map(pair=>pair[0]))}.map(input=>input.toLowerCase())));`],
 {encoding:'utf8',timeout:10000,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}});
 expect(JSON.parse(output)).toEqual(contexts.map(pair=>pair[1]));
});
contexts.forEach(([input,expected],i)=>test('review Unicode contextual lowercase '+i,()=>{expect(lower(input)).toBe(expected);}));
test('review all lone surrogate units remain unchanged through interpreted lowercase',()=>{
 let input='';for(let unit=0xd800;unit<=0xdfff;unit++)input+=String.fromCharCode(unit)+'\0';
 expect(lower(input)).toBe(input);
});
test('review longest admitted expansion reaches the exact output budget',()=>{
 expect(lower('İ'.repeat(65536))).toBe('i\u0307'.repeat(65536));
});
test('review long ignorable runs use original input context across every sigma',()=>{
 const marks='\u0345'.repeat(16380),input='A'+marks+'Σ'+marks+'BΣ';
 expect(lower(input)).toBe('a'+marks+'σ'+marks+'bς');
});
test('review repeated sigma runs retain forward and backward contexts',()=>{
 expect(lower('A'+'Σ'.repeat(65535))).toBe('a'+'σ'.repeat(65534)+'ς');
});
test('review Unicode conversion preserves argument-before-receiver order and captured intrinsic',()=>{
 const [completion,context]=run(`let trace='';const lower=String.prototype.toLowerCase;
 function arg(){trace=trace+'a';return 1;}
 const receiver={toString(){trace=trace+'s';String.prototype.toLowerCase=function(){return 'custom';};return 'AΣİ';}};
 const value=lower.call(receiver,arg());const proof=value==='aσi\u0307' && trace==='as' && 'XYZ'.toLowerCase()==='custom';`);
 expect(hasExecutionBoundary(completion)).toBe(false);expect(completion).toBe(Undefined);expect(context.value.scope.proof).toMatchObject({value:true});
});
test('review Unicode finite choices and thrown conversion retain complete outcomes',()=>{
 const [completion,context]=run(`let calls=0,answer='';try{answer=String.prototype.toLowerCase.call({toString(){calls=calls+1;if(flag)throw 'stop';return 'AΣ';}});}catch(e){answer=e;}
 const proof=calls===1 && (flag?answer==='stop':answer==='aς');`,{flag:ESBoolean()});
 expect(hasExecutionBoundary(completion)).toBe(false);expect(completion).toBe(Undefined);expect(context.value.scope.proof).toMatchObject({value:true});
});
test('review oversize Unicode input retains coercion effect and completed Unicode sibling',()=>{
 const [completion]=run(`let trace='',caught=false;try{const answer=String.prototype.toLowerCase.call({toString(){trace='converted';return flag?input:'İ';}});trace=answer;}catch(e){caught=true;}finally{trace=trace+'!';}`,
 {input:ESString('İ'.repeat(65537)),flag:ESBoolean()});
 expect(isForkedCompletion(completion)).toBe(true);if(!isForkedCompletion(completion))throw Error('Expected budget sibling');
 expect(completion.consequent[0]).toMatchObject({type:'ExecutionBoundary',kind:'budget'});
 expect(completion.consequent[1].value.scope.trace).toMatchObject({value:'converted'});
 expect(completion.consequent[1].value.scope.caught).toMatchObject({value:false});
 expect(hasExecutionBoundary(completion.alternate[0])).toBe(false);expect(completion.alternate[0]).toBe(Undefined);expect(completion.alternate[1].value.scope.trace).toMatchObject({value:'i\u0307!'});
});
test('review open text remains an explicit boundary beside a supported Unicode sibling',()=>{
 const [completion]=run(`let trace='';const value=String.prototype.toLowerCase.call({toString(){trace='converted';return flag?input:'AΣ';}});trace=value;`,{input:ESString(),flag:ESBoolean()});
 expect(isForkedCompletion(completion)).toBe(true);if(!isForkedCompletion(completion))throw Error('Expected unsupported sibling');
 expect(completion.consequent[0]).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});
 expect(completion.consequent[1].value.scope.trace).toMatchObject({value:'converted'});
 expect(hasExecutionBoundary(completion.alternate[0])).toBe(false);expect(completion.alternate[0]).toBe(Undefined);expect(completion.alternate[1].value.scope.trace).toMatchObject({value:'aς'});
});

// The oracle obtains mappings/properties from pinned Node, independently of UCD parsing.
type ScalarOracle={node:string;unicode:string;count:number;scalarHash:string;maximumExpansion:number;
 mappings:Array<[number,string]>;cased:Array<[number,number]>;ignorable:Array<[number,number]>};
let scalarOracle:ScalarOracle|undefined;
function nativeScalars():ScalarOracle {
 if(scalarOracle)return scalarOracle;
 const source=String.raw`
 const crypto=require('crypto'),hash=crypto.createHash('sha256');
 const cased=/\p{Cased}/u,ignorable=/\p{Case_Ignorable}/u;
 const maps=[],casedRanges=[],ignorableRanges=[];let count=0,maximumExpansion=0;
 function record(ranges,code,yes){if(!yes)return;const last=ranges[ranges.length-1];if(last&&last[1]+1===code)last[1]=code;else ranges.push([code,code]);}
 for(let code=0;code<=0x10ffff;code++){
  if(code>=0xd800&&code<=0xdfff)continue;
  const input=String.fromCodePoint(code),lower=input.toLowerCase();
  if(lower!==input)maps.push([code,lower]);
  maximumExpansion=Math.max(maximumExpansion,lower.length/input.length);
  record(casedRanges,code,cased.test(input));record(ignorableRanges,code,ignorable.test(input));
  hash.update(lower+'\0','utf16le');count++;
 }
 process.stdout.write(JSON.stringify({node:process.version,unicode:process.versions.unicode,count,maximumExpansion,
 mappings:maps,cased:casedRanges,ignorable:ignorableRanges,scalarHash:hash.digest('hex')}));`;
 scalarOracle=JSON.parse(execFileSync(node(),['-e',source],{encoding:'utf8',timeout:20000,maxBuffer:1048576,
  env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}}));
 expect(scalarOracle!.node).toBe('v24.21.0');expect(scalarOracle!.unicode).toBe('17.0');
 expect(scalarOracle!.count).toBe(1112064);return scalarOracle!;
}
function canonicalRanges(input:ReadonlyArray<[number,number]>):Array<[number,number]> {
 const result:Array<[number,number]>=[];
 for(const [start,end] of input){expect(Number.isInteger(start)&&Number.isInteger(end)&&start>=0&&end<=0x10ffff&&start<=end).toBe(true);
  const last=result[result.length-1];if(last){expect(start>last[1]).toBe(true);if(start===last[1]+1){last[1]=end;continue;}}
  result.push([start,end]);
 }
 return result;
}
test('review generated lowercase and context properties match pinned Node across every scalar',()=>{
 const data=require('../src/string/unicode-lowercase-data') as {
  lowercaseMappings:ReadonlyArray<[number,string]>;casedRanges:ReadonlyArray<[number,number]>;caseIgnorableRanges:ReadonlyArray<[number,number]>;
  unicodeLowercaseVersion:string;maximumLowercaseExpansion:number};
 const oracle=nativeScalars();expect(data.unicodeLowercaseVersion).toBe('17.0.0');
 let previous=-1;for(const [code,mapping] of data.lowercaseMappings){
  expect(Number.isInteger(code)&&code>previous&&code<=0x10ffff&&typeof mapping==='string').toBe(true);previous=code;
 }
 expect(data.lowercaseMappings.filter(([code,mapping])=>mapping!==String.fromCodePoint(code))).toEqual(oracle.mappings);
 expect(canonicalRanges(data.casedRanges)).toEqual(oracle.cased);
 expect(canonicalRanges(data.caseIgnorableRanges)).toEqual(oracle.ignorable);
 expect(data.maximumLowercaseExpansion).toBe(oracle.maximumExpansion);expect(oracle.maximumExpansion).toBe(2);
},30000);
test('review all Unicode scalars traverse actual interpreted lowercase in bounded strings',()=>{
 const hash=createHash('sha256');let chunk:string[]=[];let count=0;
 const flush=()=>{if(chunk.length){hash.update(Buffer.from(lower(chunk.join('')),'utf16le'));chunk=[];}};
 for(let code=0;code<=0x10ffff;code++){
  if(code>=0xd800&&code<=0xdfff)continue;
  // NUL isolates casing context; at most49152 UTF-16 units per interpreted call.
  chunk.push(String.fromCodePoint(code)+'\0');count++;if(chunk.length===16384)flush();
 }
 flush();expect(count).toBe(1112064);expect(hash.digest('hex')).toBe(nativeScalars().scalarHash);
},30000);
