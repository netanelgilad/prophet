import {execFileSync} from 'child_process';
import {readdirSync} from 'fs';
import {join} from 'path';
import {evaluateCode,nodeInitialExecutionContext,hasExecutionBoundary,isForkedCompletion} from '../src';
import {setVariablesInScope} from '../src/execution-context/ExecutionContext';
import {Any,ESNumber,Undefined,TESNumber} from '../src/types';
import {ESBoolean} from '../src/boolean/ESBoolean';
import {ESString} from '../src/string/String';
import {withValue} from '../src/conversion/toString';
import {assertPinnedNode,compareModule} from './commonjs/oracle';
import {loadTest262,runTest262Variant,test262Root,variantsFor} from './test262/runner';

beforeAll(assertPinnedNode);
function run(source:string,inputs:{[name:string]:Any}={}){return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,inputs));}
function normal(source:string,inputs:{[name:string]:Any}={}){const [done,context]=run(source,inputs);expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);return context;}
function native(source:string){return JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,['--no-global-search-paths','-e',source],{encoding:'utf8',timeout:10000,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}}));}
function encoded(value:number|undefined){return {text:String(value),negativeZero:Object.is(value,-0)};}
for(const expression of ['', 'undefined','null','true','false','"2.5"','"-2.5"','"bad"','""','"  "','"0x10"','NaN','Infinity','-Infinity','0','-0','0.5','-0.5','1.5','-1.5','2.5','-2.5','0.49999999999999994','0.5000000000000001','-0.49999999999999994','-0.5000000000000001','5e-324','-5e-324','1e-300','-1e-300','4503599627370495.5','4503599627370497','-4503599627370497','9007199254740991','-9007199254740991','1.7976931348623157e308'])test('round returns an exact Number for '+(expression||'no argument'),()=>{
 const expected=native(`const n=Math.round(${expression});process.stdout.write(JSON.stringify({text:String(n),negativeZero:Object.is(n,-0)}));`);
 const result=normal(`const answer=Math.round(${expression});`).value.scope.answer as TESNumber;
 expect(result.type).toBe('number');expect(encoded(result.value)).toEqual(expected);
});
test('round finite choices retain both correlation and an unknown result equality',()=>{
 const context=normal(`const value=flag?-1.5:2.5;const rounded=Math.round(value);const proof=flag?rounded===-1:rounded===3;const uncertain=rounded===3;`,{flag:ESBoolean()});
 expect(context.value.scope.proof).toMatchObject({value:true});expect(context.value.scope.uncertain).toMatchObject({value:undefined});
});
test('round converts an unknown Boolean to exact guarded zero or one',()=>{
 const context=normal(`const answer=Math.round(flag);const proof=flag?answer===1:answer===0;`,{flag:ESBoolean()});expect(context.value.scope.proof).toMatchObject({value:true});
});
test('round runs number-hint coercion in order with the original receiver and live fallback lookup',()=>{
 expect(compareModule(`let trace='';const parent={toString:function(){trace=trace+'old';return '10';}};function Input(){}Input.prototype=parent;const input=new Input();input.valueOf=function(){trace=trace+'v';parent.toString=function(){trace=trace+'s';return '-2.5';};if(this!==input)throw 'receiver';return {};};const rounded=Math.round(input);module.exports=trace==='vs'&&rounded===-2;`).loaded).toMatchObject({value:true});
});
test('round coercion throw retains effects and finally without evaluating fallback',()=>{
 expect(compareModule(`let trace='',caught='';const input={valueOf:function(){trace=trace+'v';throw 7;},toString:function(){trace=trace+'wrong';return '1';}};try{Math.round(input);trace=trace+'wrong';}catch(error){caught=error;}finally{trace=trace+'f';}module.exports=trace==='vf'&&caught===7;`).loaded).toMatchObject({value:true});
});
test('round evaluates extra arguments before conversion and never coerces their values',()=>{
 expect(compareModule(`let trace='';const input={valueOf:function(){trace=trace+'c';return 2.5;}};function extra(){trace=trace+'a';return {valueOf:function(){throw 'wrong';}};}const result=Math.round(input,extra());module.exports=result===3&&trace==='ac';`).loaded).toMatchObject({value:true});
});
for(const open of [ESNumber(),ESString()])test('open '+open.type+' rounding stops after conversion effects without guessing NaN',()=>{
 const [done,context]=run(`let trace='',caught=false,finished=false;const input={valueOf:function(){trace='converted';return open;}};try{Math.round(input);}catch(error){caught=true;}finally{finished=true;}`,{open});
 expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});expect(context.value.scope.trace).toMatchObject({value:'converted'});expect(context.value.scope.caught).toMatchObject({value:false});expect(context.value.scope.finished).toMatchObject({value:false});
});
test('round open-result boundary keeps normal sibling and exact reached conversion state',()=>{
 const [done]=run(`let trace='',finished=false;const input={valueOf:function(){trace=flag?'open':'known';return flag?open:-2.5;}};let answer;try{answer=Math.round(input);}finally{finished=true;}`,{flag:ESBoolean(),open:ESNumber()});
 expect(isForkedCompletion(done)).toBe(true);if(!isForkedCompletion(done))throw Error('expected alternatives');
 expect(done.consequent[0]).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});expect(withValue(done.consequent[1].value.scope.trace,done.consequent[1],(value,context)=>[value,context])[0]).toMatchObject({value:'open'});expect(done.consequent[1].value.scope.finished).toMatchObject({value:false});
 expect(done.alternate[0]).toBe(Undefined);expect(done.alternate[1].value.scope.answer).toMatchObject({value:-2});expect(done.alternate[1].value.scope.finished).toMatchObject({value:true});
});
for(const method of ['round','random'])test(method+' is nonconstructible after argument effects and before body/coercion',()=>{
 expect(compareModule(`let trace='',caught=false;function argument(){trace='arg';return {valueOf:function(){trace='wrong';throw 'wrong';}};}try{new Math.${method}(argument());}catch(error){caught=error instanceof TypeError;}finally{trace=trace+'f';}module.exports=caught&&trace==='argf';`).loaded).toMatchObject({value:true});
 expect(compareModule(`let caught='';function argument(){throw 'argument';}try{new Math.${method}(argument());}catch(error){caught=error;}module.exports=caught==='argument';`).loaded).toMatchObject({value:true});
});
test('round aliases and call preserve stable method identity and ignored receiver',()=>{
 expect(compareModule(`const method=Math.round;const receiver={valueOf:function(){throw 'wrong';}};module.exports=method===Math.round&&method.call(receiver,1.5)===2&&method(-1.5)===-1;`).loaded).toMatchObject({value:true});
});
test('random keeps independent symbolic values, ignores coercion and supports aliases and call',()=>{
 const context=normal(`let trace='';const method=Math.random;const input={valueOf:function(){throw 'wrong';}};const first=method(input,(trace='evaluated'));const second=method.call(input,input);const identity=method===Math.random;const same=first===first;const uncertain=first===second;const effects=trace==='evaluated';`);
 for(const key of ['identity','same','effects'])expect(context.value.scope[key]).toMatchObject({value:true});expect(context.value.scope.uncertain).toMatchObject({value:undefined});expect((context.value.scope.first as TESNumber).value).toBeUndefined();expect((context.value.scope.second as TESNumber).value).toBeUndefined();
});
test('all whole Math.round candidates are audited without trimmed source',()=>{
 const results:Array<{file:string;variant:string;error:string}>=[];
 const files=readdirSync(join(test262Root,'test/built-ins/Math/round')).filter(name=>name.endsWith('.js')).sort();expect(files).toHaveLength(10);
 for(const name of files){const file=loadTest262('built-ins/Math/round/'+name);let variants;try{variants=variantsFor(file);}catch(error){results.push({file:name,variant:'metadata',error:String(error)});continue;}for(const variant of variants){let error='';try{runTest262Variant(file,variant);}catch(failure){error=String(failure);}results.push({file:name,variant,error});}}
 console.log('P057_ROUND_CANDIDATES',JSON.stringify(results));
 const active=['S15.8.2.15_A1.js','S15.8.2.15_A2.js','S15.8.2.15_A3.js','S15.8.2.15_A4.js','S15.8.2.15_A5.js','S15.8.2.15_A6.js'];
 for(const result of results){if(active.includes(result.file))expect(result.error).toBe('');else expect(result.error).not.toBe('');}
});
