import {execFileSync} from 'child_process';
import {evaluateCode,nodeInitialExecutionContext,hasExecutionBoundary} from '../src';
import {setVariablesInScope} from '../src/execution-context/ExecutionContext';
import {ESString} from '../src/string/String';
import {ESBoolean} from '../src/boolean/ESBoolean';
import {Any,Undefined} from '../src/types';
import {assertPinnedNode} from './commonjs/oracle';
import {loadTest262,runTest262Variant} from './test262/runner';
beforeAll(assertPinnedNode);
function run(source:string,inputs:{[name:string]:Any}={}) {
 return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,inputs));
}
const cases=[
 ['ÉÇÖ','éçö'],['\u0130Iıß','i\u0307iıß'],['Σ','σ'],['AΣ','aς'],['AΣB','aσb'],
 ['A.Σ','a.ς'],['AΣ.b','aσ.b'],['\u0345Σ','\u0345σ'],['Α\u0345Σ','α\u0345ς'],
 ['AΣ\u0345','aς\u0345'],['AΣ\u0345Α','aσ\u0345α'],['A\u180eΣ\u180e','a\u180eς\u180e'],
 ['\ud801\udc00Σ','\ud801\udc28ς'],['AΣ\ud835\udca2','aσ\ud835\udca2'],
 ['\ud800A\udfffΣ','\ud800a\udfffσ'],['😀\u0378A','😀\u0378a'],['\u1f88','\u1f80']
];
cases.forEach(([input,expected],index)=>test('Unicode default lowercase contract '+index,()=>{
 const [completion,context]=run('const result=input.toLowerCase();const original=input;',{input:ESString(input)});
 expect(hasExecutionBoundary(completion)).toBe(false);expect(completion).toBe(Undefined);expect(context.value.scope.result).toMatchObject({value:expected});
 expect(context.value.scope.original).toMatchObject({value:input});
}));
test('pinned Node independently checks Unicode mappings and context contracts',()=>{
 const result=JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,['-e',
  `process.stdout.write(JSON.stringify(${JSON.stringify(cases)}.map(([input])=>input.toLowerCase())));`],{encoding:'utf8'}));
 expect(result).toEqual(cases.map(pair=>pair[1]));
});
test('full input allowance admits full lowercase expansion',()=>{
 const [completion,context]=run('const result=input.toLowerCase();',{input:ESString('İ'.repeat(65536))});
 expect(hasExecutionBoundary(completion)).toBe(false);expect(completion).toBe(Undefined);expect(context.value.scope.result).toMatchObject({value:'i\u0307'.repeat(65536)});
});
test('long case-ignorable context resolves using the original input',()=>{
 const marks='\u0345'.repeat(30000);
 const [completion,context]=run('const result=input.toLowerCase();',{input:ESString('Α'+marks+'Σ'+marks)});
 expect(hasExecutionBoundary(completion)).toBe(false);expect(completion).toBe(Undefined);expect(context.value.scope.result).toMatchObject({value:'α'+marks+'ς'+marks});
});
test('Unicode finite choices retain conversion effects correlation and an unknown answer',()=>{
 const [completion,context]=run(`let calls=0;const receiver={toString(){calls=calls+1;return flag?'AΣ':'İ';}};
 const result=String.prototype.toLowerCase.call(receiver);const proof=calls===1 && (flag?result==='aς':result==='i\u0307');
 const unknown=result==='aς';`,{flag:ESBoolean()});
 expect(hasExecutionBoundary(completion)).toBe(false);expect(completion).toBe(Undefined);expect(context.value.scope.proof).toMatchObject({value:true});
 expect(context.value.scope.unknown).toMatchObject({value:undefined});
});
test('Unicode conversion may throw before casing and preserves its sibling',()=>{
 const [completion,context]=run(`let calls=0;let result;try{result=String.prototype.toLowerCase.call({toString(){calls=calls+1;if(flag)throw 'stop';return 'É';}});}catch(e){result=e;}
 const proof=calls===1 && (flag?result==='stop':result==='é');`,{flag:ESBoolean()});
 expect(hasExecutionBoundary(completion)).toBe(false);expect(completion).toBe(Undefined);
 expect(context.value.scope.proof).toMatchObject({value:true});
});

test('whole remaining lowercase candidates retain explicit compatibility frontiers',()=>{
 const files=['S15.5.4.16_A1_T1.js','S15.5.4.16_A1_T2.js','S15.5.4.16_A1_T6.js','S15.5.4.16_A1_T7.js',
  'S15.5.4.16_A1_T8.js','S15.5.4.16_A1_T9.js','S15.5.4.16_A1_T14.js','S15.5.4.16_A2_T1.js',
  'S15.5.4.16_A8.js','S15.5.4.16_A9.js','S15.5.4.16_A10.js','S15.5.4.16_A11.js','name.js'];
 const results:Array<{file:string;variant:string;error:string}>=[];
 for(const name of files){const file=loadTest262('built-ins/String/prototype/toLowerCase/'+name);
  for(const variant of ['sloppy','strict'] as Array<'sloppy'|'strict'>){
   let error='';try{runTest262Variant(file,variant);}catch(failure){error=String(failure);}
   // A newly passing whole file must move to the active conformance corpus.
   expect(error).not.toBe('');results.push({file:name,variant,error});
  }
 }
 expect(results).toHaveLength(26);console.log('P054_INACTIVE_LOWERCASE',JSON.stringify(results));
});
