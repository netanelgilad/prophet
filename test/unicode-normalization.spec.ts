import {createConsoleModel} from '../src/node/console';
import {resolveBoolean} from '../src/symbolic';
import {execFileSync} from 'child_process';
import {evaluateCode,nodeInitialExecutionContext,hasExecutionBoundary} from '../src';
import {setVariablesInScope} from '../src/execution-context/ExecutionContext';
import {ESString} from '../src/string/String';
import {ESBoolean} from '../src/boolean/ESBoolean';
import {Any,Undefined} from '../src/types';
import {assertPinnedNode} from './commonjs/oracle';
import {loadTest262,runTest262Variant} from './test262/runner';
const forms=['NFC','NFD','NFKC','NFKD'];
const inputs=['é','e\u0301','\u1e9b\u0323','\u00c5\u2adc\u0958\u2126\u0344',
 '\u0301\u0323A','A\u0305\u0301','A\u0327\u0301','\u1100\u1161\u11a8','\uac00\u11a8',
 '\u09c7\u09be','\ufdfa','\ufb03\uff21\u2163','\ud834\udd5e','\ud800é\udfff','😀\u0378',
 'a\u0315\u0300\u05ae\u0301'];
let expected:string[][];
beforeAll(()=>{assertPinnedNode();expected=JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,
 ['--no-global-search-paths','-e','const fs=require("fs");const {inputs,forms}=JSON.parse(fs.readFileSync(0,"utf8"));process.stdout.write(JSON.stringify(inputs.map(s=>forms.map(f=>s.normalize(f)))));'],
 {input:JSON.stringify({inputs,forms}),encoding:'utf8',timeout:10000,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}}));});
function run(source:string,inputs:{[name:string]:Any}={}){return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,inputs));}
inputs.forEach((input,index)=>test('all normalization forms match pinned Node and are idempotent '+index,()=>{
 forms.forEach((form,fi)=>{
  const [done,context]=run('const result=input.normalize(form);const stable=result.normalize(form)===result;',
   {input:ESString(input),form:ESString(form)});
  expect(hasExecutionBoundary(done)).toBe(false);expect(done).toBe(Undefined);
  expect(context.value.scope.result).toMatchObject({value:expected[index][fi]});
  expect(context.value.scope.stable).toMatchObject({value:true});
 });
}));
test('receiver and form conversion effects precede normalization with correlated choices',()=>{
 const [done,context]=run(`let trace='';const receiver={toString(){trace=trace+'r';return flag?'é':'ﬃ';}};
 const form={toString(){trace=trace+'f';return flag?'NFD':'NFKC';}};
 const result=String.prototype.normalize.call(receiver,form);
 const proof=trace==='rf' && (flag?result==='é':result==='ffi'); const unknown=result==='ffi';`,{flag:ESBoolean()});
 expect(hasExecutionBoundary(done)).toBe(false);expect(done).toBe(Undefined);
 expect(context.value.scope.proof).toMatchObject({value:true});expect(context.value.scope.unknown).toMatchObject({value:undefined});
});
test('conditional undefined form selects NFC and invalid form throws after effects',()=>{
 const [done,context]=run(`let trace='';let result='';try{result=String.prototype.normalize.call({toString(){trace=trace+'r';return 'é';}},flag?undefined:{toString(){trace=trace+'f';return 'bad';}});}catch(e){result=e.name;}finally{trace=trace+'z';}
 const proof=flag?(result==='é' && trace==='rz'):(result==='RangeError' && trace==='rfz');`,{flag:ESBoolean()});
 expect(hasExecutionBoundary(done)).toBe(false);expect(done).toBe(Undefined);expect(context.value.scope.proof).toMatchObject({value:true});
});
test('form conversion throw preserves its completed Unicode sibling and finally',()=>{
 const [done,context]=run(`let trace='';let result='';try{result='é'.normalize({toString(){trace=trace+'f';if(flag)throw 'stop';return 'NFD';}});}catch(e){result=e;}finally{trace=trace+'z';}
 const proof=trace==='fz' && (flag?result==='stop':result==='é');`,{flag:ESBoolean()});
 expect(hasExecutionBoundary(done)).toBe(false);expect(done).toBe(Undefined);expect(context.value.scope.proof).toMatchObject({value:true});
});
for(const input of [ESString(),ESString('a'.repeat(65537))])test('invalid form RangeError precedes unknown or oversized receiver analysis limit',()=>{
 const [done,context]=run(`let trace='';let result='';try{result=input.normalize({toString(){trace='form';return null;}});}catch(e){result=e.name;}const proof=trace==='form' && result==='RangeError';`,{input});
 expect(hasExecutionBoundary(done)).toBe(false);expect(done).toBe(Undefined);expect(context.value.scope.proof).toMatchObject({value:true});
});
test('valid form conversion effects are retained before input budget stop',()=>{
 const [done,context]=run(`let trace='';input.normalize({toString(){trace='form';return 'NFD';}});trace='after';`,{input:ESString('a'.repeat(65537))});
 expect(done).toMatchObject({type:'ExecutionBoundary',kind:'budget'});expect(context.value.scope.trace).toMatchObject({value:'form'});
});
test('recursive canonical and compatibility expansion retain full input allowance',()=>{
 for(const [input,form,output] of [['\u1f82','NFD','\u03b1\u0313\u0300\u0345'],['\ufdfa','NFKD','\u0635\u0644\u0649 \u0627\u0644\u0644\u0647 \u0639\u0644\u064a\u0647 \u0648\u0633\u0644\u0645']]){
  const [done,context]=run('const result=input.normalize(form);',{input:ESString(input.repeat(65536)),form:ESString(form)});
  expect(hasExecutionBoundary(done)).toBe(false);expect(done).toBe(Undefined);expect(context.value.scope.result).toMatchObject({value:output.repeat(65536)});
 }
});
test('long reverse-class sequence is reordered stably across the original starter segment',()=>{
 const input='a'+'\u0315\u0300\u0323'.repeat(21000);
 const [done,context]=run('const result=input.normalize("NFD");',{input:ESString(input)});
 expect(hasExecutionBoundary(done)).toBe(false);expect(done).toBe(Undefined);
 expect(context.value.scope.result).toMatchObject({value:'a'+'\u0323'.repeat(21000)+'\u0300'.repeat(21000)+'\u0315'.repeat(21000)});
});
test('remaining complete normalization candidates retain explicit shared frontiers',()=>{
 const files=['return-abrupt-from-form-as-symbol.js','return-abrupt-from-this-as-symbol.js','return-normalized-string-from-coerced-form.js','length.js','name.js','normalize.js'];
 const results:Array<{file:string;variant:string;error:string}>=[];
 for(const name of files){const file=loadTest262('built-ins/String/prototype/normalize/'+name);
  for(const variant of ['sloppy','strict'] as Array<'sloppy'|'strict'>){let error='';try{runTest262Variant(file,variant);}catch(failure){error=String(failure);}expect(error).not.toBe('');results.push({file:name,variant,error});}
 }expect(results).toHaveLength(12);console.log('P055_INACTIVE_NORMALIZE',JSON.stringify(results));
});

test('ordered external receiver and form effects survive finite normal and thrown results',()=>{
 const console=createConsoleModel(),flag=ESBoolean();
 const [done,context]=run(`console.log('before');try{const result=String.prototype.normalize.call({toString(){console.log('receiver');return 'é';}},{toString(){console.log('form');return flag?'NFD':'invalid';}});console.log(result);}catch(e){console.log(e.name);}finally{console.log('finally');}`,{console:console.module,flag});
 expect(hasExecutionBoundary(done)).toBe(false);expect(done).toBe(Undefined);
 const paths=console.inspectOutput(context);expect(paths).toHaveLength(2);
 for(const path of paths){const selected=resolveBoolean(flag,path.knowledge);expect(typeof selected).toBe('boolean');
  expect(path.chunks.map(chunk=>chunk.value)).toEqual(['before\n','receiver\n','form\n',selected?'é\n':'RangeError\n','finally\n']);}
});
