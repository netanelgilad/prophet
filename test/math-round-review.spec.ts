import {execFileSync,spawnSync} from 'child_process';
import {mkdtempSync,writeFileSync} from 'fs';
import {tmpdir} from 'os';
import {join,resolve} from 'path';
import {removeSync} from 'fs-extra';
import {runFile,RuntimeOptions} from '../src/cli/runtime';
import {getProperties} from '../src/execution-context/Heap';
import {Math as ESMath} from '../src/math/Math';
import {evaluateCode,nodeInitialExecutionContext,hasExecutionBoundary,isForkedCompletion} from '../src';
import {Any,ESNumber,Undefined,ESNull,isThrownValue} from '../src/types';
import {ESString} from '../src/string/String';
import {ESBoolean} from '../src/boolean/ESBoolean';
import {ESObject} from '../src/Object';
import {setVariablesInScope} from '../src/execution-context/ExecutionContext';
import {toPrimitiveSymbol} from '../src/Object/wellKnownSymbols';
import {createConsoleModel} from '../src/node/console';
import {assertPinnedNode} from './commonjs/oracle';
beforeAll(assertPinnedNode);
function run(source:string,inputs:{[name:string]:Any}={}){return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,inputs));}
function native(source:string,input:any=null):any{return JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,['-e',source],{input:JSON.stringify(input),encoding:'utf8',timeout:10000,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}}));}
function encoded(value:number):string{return Object.is(value,-0)?'-0':String(value);}
const numericSources=['','undefined','null','true','false','NaN','Infinity','-Infinity','0','-0','0.5','-0.5','1.5','-1.5','2.5','-2.5',
 '0.49999999999999994','0.5000000000000001','-0.49999999999999994','-0.5000000000000001','1.4999999999999998','1.5000000000000002','-1.4999999999999998','-1.5000000000000002',
 '5e-324','-5e-324','2.2250738585072014e-308','-2.2250738585072014e-308','1.7976931348623157e308','-1.7976931348623157e308',
 '4503599627370495.5','-4503599627370495.5','9007199254740991','-9007199254740991',
 '""','"  -0.5  "','"0x10"','"0b11"','"0o17"','"Infinity"','"-Infinity"','"not numeric"','"1_0"'];
let expectations:string[];
beforeAll(()=>{expectations=native(`const sources=JSON.parse(require('fs').readFileSync(0,'utf8'));process.stdout.write(JSON.stringify(sources.map(source=>{const n=eval('Math.round('+source+')');return Object.is(n,-0)?'-0':String(n);})));`,numericSources);});
for(let index=0;index<numericSources.length;index++)test('review round concrete native number encoding '+(numericSources[index]||'no argument'),()=>{
 const [done,context]=run(`const answer=Math.round(${numericSources[index]});const kind=typeof answer;`);
 expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);expect(context.value.scope.answer).toMatchObject({type:'number'});expect(context.value.scope.kind).toMatchObject({value:'number'});
 expect(encoded((context.value.scope.answer as ReturnType<typeof ESNumber>).value!)).toBe(expectations[index]);
});
test('review ties signed zero and floor-plus-half counterexample are visible in interpreted arithmetic',()=>{
 const source=`const a=Math.round(0.49999999999999994),b=Math.round(-0.5),c=Math.round(-1.5),n=Math.round('bad');const proof=a===0&&1/a===Infinity&&b===0&&1/b===-Infinity&&c===-1&&n!==n;`;
 expect(native(source+`process.stdout.write(JSON.stringify(proof));`)).toBe(true);const [done,context]=run(source);expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});
});
test('review coercion reads mutated prototype fallback once with original receiver',()=>{
 const source=`let trace='';function Input(){};const input=new Input();Input.prototype.toString=function(){throw 'old';};Input.prototype.valueOf=function(){trace=trace+(this===input?'v':'wrong');Input.prototype.toString=function(){trace=trace+(this===input?'s':'wrong');return '-0.5';};return {};};const answer=Math.round(input);const proof=trace==='vs'&&1/answer===-Infinity;`;
 expect(native(source+`process.stdout.write(JSON.stringify(proof));`)).toBe(true);const [done,context]=run(source);expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});
});
test('review ordinary coercion throws and finite results retain external effect order and unknown equality',()=>{
 const console=createConsoleModel();const [done,context]=run(`let calls=0,answer=0;console.log('before');try{answer=Math.round({valueOf(){calls=calls+1;console.log('convert');if(fail)throw 'stop';return choose?1.5:-1.5;}});}catch(e){answer=e;}finally{console.log('finally');}const proof=calls===1&&(fail?answer==='stop':(choose?answer===2:answer===-1));const uncertain=answer===2;`,{fail:ESBoolean(),choose:ESBoolean(),console:console.module});
 expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});expect(context.value.scope.uncertain).toMatchObject({value:undefined});
 console.inspectOutput(context).forEach(path=>expect(path.chunks.map(chunk=>chunk.value)).toEqual(['before\n','convert\n','finally\n']));
});
for(const input of [ESNumber(),ESString()])test('review unknown '+input.type+' stops after conversion and preserves normal sibling',()=>{
 const [done]=run(`let trace='',caught=false,finished=false;try{const answer=Math.round({valueOf(){trace='converted';return flag?input:-0.5;}});trace=1/answer===-Infinity?'negative zero':'wrong';}catch(e){caught=true;}finally{finished=true;}`,{input,flag:ESBoolean()});
 expect(isForkedCompletion(done)).toBe(true);if(!isForkedCompletion(done))throw Error('Expected fork');
 expect(done.consequent[0]).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});expect(done.consequent[1].value.scope.trace).toMatchObject({value:'converted'});expect(done.consequent[1].value.scope.caught).toMatchObject({value:false});expect(done.consequent[1].value.scope.finished).toMatchObject({value:false});
 expect(done.alternate[0]===Undefined).toBe(true);expect(done.alternate[1].value.scope.trace).toMatchObject({value:'negative zero'});expect(done.alternate[1].value.scope.finished).toMatchObject({value:true});
});
test('review extra argument expressions run before first-argument coercion but extra values are ignored',()=>{
 const source=`let trace='';const input={valueOf(){trace=trace+'v';return 1.5;}};function extra(){trace=trace+'e';return {valueOf(){throw 'ignored';},toString(){throw 'ignored';}};}const answer=Math.round(input,extra());const proof=trace==='ev'&&answer===2;`;
 expect(native(source+`process.stdout.write(JSON.stringify(proof));`)).toBe(true);const [done,context]=run(source);expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});
});
test('review later argument throw precedes any rounding coercion',()=>{
 const source=`let trace='',caught='';const input={valueOf(){trace='wrong';return 1.5;}};function extra(){trace='extra';throw 'later argument';}try{Math.round(input,extra());}catch(e){caught=e;}const proof=trace==='extra'&&caught==='later argument';`;
 expect(native(source+`process.stdout.write(JSON.stringify(proof));`)).toBe(true);const [done,context]=run(source);expect(done===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});
});
test('review captured round alias and borrowed call survive intrinsic replacement during coercion',()=>{
 const source=`const round=Math.round;let trace='';const input={valueOf(){trace='converted';Math.round=function(){return 99;};return 1.5;}};const answer=round.call({ignored:true},input);const proof=answer===2&&trace==='converted'&&Math.round()===99&&round!==Math.round;`;
 expect(native(source+`process.stdout.write(JSON.stringify(proof));`)).toBe(true);const [done,context]=run(source);expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});
});
for(const name of ['round','random'])test('review native '+name+' construction retains arguments and rejects before coercion',()=>{
 const source=`let trace='',caught='';function argument(){trace=trace+'a';return {valueOf(){trace=trace+'wrong';throw 'coercion';}};}try{new Math.${name}(argument());}catch(error){caught=error.name;}finally{trace=trace+'f';}const proof=caught==='TypeError'&&trace==='af';`;
 expect(native(source+`process.stdout.write(JSON.stringify(proof));`)).toBe(true);const [done,context]=run(source);expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});
 const thrown=`let answer='';function argument(){throw 'argument';}try{new Math.${name}(argument());}catch(error){answer=error;}const proof=answer==='argument';`;
 expect(native(thrown+`process.stdout.write(JSON.stringify(proof));`)).toBe(true);const [completion,after]=run(thrown);expect(completion===Undefined).toBe(true);expect(after.value.scope.proof).toMatchObject({value:true});
});
test('review random aliases preserve function identity and independent symbolic draws without coercing arguments',()=>{
 const [done,context]=run(`let calls=0;const random=Math.random;const argument={valueOf(){calls=calls+1;throw 'ignored';}};const a=random(argument),b=Math.random.call(null,argument);const proof=random===Math.random&&calls===0&&typeof a==='number'&&typeof b==='number';const equal=a===b;const less=a<b;`,{});
 expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});expect(context.value.scope.equal).toMatchObject({value:undefined});expect(context.value.scope.less).toMatchObject({value:undefined});
 expect(context.value.scope.a).not.toBe(context.value.scope.b);
});
for(const hook of [Undefined,ESNull,ESNumber(1)])test('review numeric primitive-hook nullish fallback or explicit legacy boundary '+hook.type,()=>{
 const input=ESObject({});input.wellKnownSymbols=new Map([[toPrimitiveSymbol,hook]]);
 const source=`let trace='';input.valueOf=function(){trace='valueOf';return -0.5;};const answer=Math.round(input);const proof=trace==='valueOf'&&1/answer===-Infinity;`;
 if(hook===Undefined||hook===ESNull){const [done,context]=run(source,{input});expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});}
 else expect(()=>run(source,{input})).toThrow(/Symbol.toPrimitive numeric conversion is not yet supported/);
});
test('review symbolic Boolean conversion stays exact and preserves unresolved result equality',()=>{
 const [done,context]=run(`const answer=Math.round(flag);const proof=flag?answer===1:answer===0;const uncertain=answer===1;`,{flag:ESBoolean()});
 expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});expect(context.value.scope.uncertain).toMatchObject({value:undefined});
});
test('review shared CLI Math object keeps independent execution heaps and initial snapshots',()=>{
 const directory=mkdtempSync(join(tmpdir(),'prophet-round-isolation-'));const file=join(directory,'entry.cjs');
 try{
  const options:RuntimeOptions={script:'entry.cjs',args:[],runtime:'node@24.21.0',maxSteps:10000,maxEvents:0};
  writeFileSync(file,`Math.round=function(){return 99;};Math.random=function(){return 99;};if(Math.round(1.5)!==99||Math.random()!==99)throw 'first mutation';`);
  const first=runFile(options,directory);expect(first.status).toBe('evaluated');expect(first.completion).toBeDefined();expect(hasExecutionBoundary(first.completion!)).toBe(false);expect(isThrownValue(first.completion!)).toBe(false);expect(isForkedCompletion(first.completion!)).toBe(false);
  expect(getProperties(ESMath,first.initial).round).toBe(ESMath.properties.round);expect(getProperties(ESMath,first.current).round).not.toBe(ESMath.properties.round);
  writeFileSync(file,`if(Math.round(1.5)!==2)throw 'round leaked';if(typeof Math.random()!=='number')throw 'random type';let caught='';try{new Math.random();}catch(e){caught=e.name;}if(caught!=='TypeError')throw 'random leaked';`);
  const second=runFile(options,directory);expect(second.status).toBe('evaluated');expect(second.completion).toBeDefined();expect(hasExecutionBoundary(second.completion!)).toBe(false);expect(isThrownValue(second.completion!)).toBe(false);expect(isForkedCompletion(second.completion!)).toBe(false);
  expect(getProperties(ESMath,second.current).round).toBe(ESMath.properties.round);expect(getProperties(ESMath,second.current).random).toBe(ESMath.properties.random);
  expect(getProperties(ESMath,first.current).round).not.toBe(getProperties(ESMath,second.current).round);
 }finally{removeSync(directory);}
});
test('review main CLI preserves graph-only output while using shared round and nonconstructible methods',()=>{
 const directory=mkdtempSync(join(tmpdir(),'prophet-round-cli-'));const file=join(directory,'entry.cjs');
 try{
  writeFileSync(file,`if(Math.round(0.49999999999999994)!==0||1/Math.round(-0.5)!==-Infinity)throw 'round';let trace='',caught='';function argument(){trace='arg';return {valueOf(){throw 'must not coerce';}};}try{new Math.round(argument());}catch(e){caught=e.name;}if(trace!=='arg'||caught!=='TypeError')throw 'constructor';if(typeof Math.random()!=='number')throw 'random';`);
  const child=spawnSync(process.env.PROPHET_NODE_BINARY||process.execPath,[resolve(__dirname,'../bin/prophet.js'),'--',file],{encoding:'utf8',timeout:30000,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}});
  expect(child.error).toBeUndefined();expect(child.status).toBe(0);expect(child.stderr).toBe('');
  const graph=JSON.parse(child.stdout);expect(Object.keys(graph).sort()).toEqual(['nodes','roots']);expect(Object.keys(graph.roots).sort()).toEqual(['completion','current','initial','program']);
 }finally{removeSync(directory);}
},30000);
