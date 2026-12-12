import {tuple} from '@deaven/tuple';
import {execFileSync} from 'child_process';
import {evaluateCode,nodeInitialExecutionContext,hasExecutionBoundary,isForkedCompletion} from '../src';
import {ExecutionContext,setVariablesInScope} from '../src/execution-context/ExecutionContext';
import {Any,ESNumber,Undefined} from '../src/types';
import {ESBoolean} from '../src/boolean/ESBoolean';
import {ESString} from '../src/string/String';
import {ESObject} from '../src/Object';
import {ESFunction} from '../src/Function/Function';
import {toPrimitiveSymbol} from '../src/Object/wellKnownSymbols';
import {selectValue} from '../src/symbolic';
import {ESNull} from '../src/types';
import {symbolicNumberArray} from '../src/array/symbolic';
import {assertPinnedNode,compareModule} from './commonjs/oracle';

beforeAll(assertPinnedNode);
function run(source:string,inputs:{[name:string]:Any}={}){return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,inputs));}
function normal(source:string,inputs:{[name:string]:Any}={}){const [done,context]=run(source,inputs);expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);return context;}
const programs=[
 `let x=1;const result=(x+=(x=10,2));module.exports=x===3&&result===3;`,
 `let count=0,keyCount=0,key='x';let obj={x:1};const saved=obj;function base(){count=count+1;return obj;}function name(){keyCount=keyCount+1;return key;}const result=(base()[name()]+=(obj={x:100},key='y',saved.x=8,2));module.exports=result===3&&saved.x===3&&obj.x===100&&count===1&&keyCount===1;`,
 `const array=[1,2,3];let i=1;const result=(array[i]+=(i=0,array.length=0,4));module.exports=result===6&&array.length===2&&array[1]===6&&array[0]===undefined;`,
 `const old={n:1,valueOf:function(){return this.n;}};const holder={x:old};const result=(holder.x+=(old.n=10,holder.x=100,2));module.exports=result===12&&holder.x===12;`,
 `let trace='';const left={valueOf:function(){trace=trace+'l';return 1;}};const right={valueOf:function(){trace=trace+'r';return '2';}};let x=left;const answer=(x+=(trace=trace+'e',right));module.exports=trace==='elr'&&answer==='12'&&x==='12';`,
 `let trace='';const right={valueOf:function(){trace=trace+'v';return 2;},toString:function(){throw 'wrong';}};const answer='x'+right;module.exports=trace==='v'&&answer==='x2';`,
 `let trace='';const left={valueOf:function(){trace=trace+'l';return '1';}};const right={valueOf:function(){trace=trace+'r';return 2;}};module.exports=left+right==='12'&&trace==='lr';`,
 `let trace='';const obj={valueOf:7,toString:function(){trace=trace+'s';if(this!==obj)throw 'receiver';return 'ok';}};module.exports=obj+2==='ok2'&&trace==='s';`,
 `let trace='';const obj={valueOf:function(){trace=trace+'v';this.toString=function(){trace=trace+'s';return 'changed';};return {};},toString:function(){throw 'old';}};let x=obj;x+=2;module.exports=x==='changed2'&&trace==='vs';`,
 `let trace='',caught=false;const x={valueOf:function(){trace=trace+'l';return 1;}};try{x+=(trace=trace+'e',{valueOf:function(){trace=trace+'r';return 2;}});}catch(error){caught=error instanceof TypeError;}module.exports=caught&&trace==='elr'&&typeof x==='object';`,
 `let trace='',caught=0;const right={valueOf:function(){trace=trace+'r';throw 7;}};let x=1;try{x+=(trace=trace+'e',right);}catch(error){caught=error;}finally{trace=trace+'f';}module.exports=x===1&&caught===7&&trace==='erf';`,
 `let trace='',caught=false;const left={valueOf:function(){trace=trace+'l';return {};},toString:function(){trace=trace+'s';return {};}};const right={valueOf:function(){trace=trace+'wrong';return 1;}};try{left+right;}catch(error){caught=error instanceof TypeError;}module.exports=caught&&trace==='ls';`,
 `let trace='',caught=false;try{missing+=(trace='wrong',1);}catch(error){caught=error instanceof ReferenceError;}module.exports=caught&&trace==='';`,
 `let trace='',caught=false;try{x+=(trace='wrong',1);let x;}catch(error){caught=error instanceof ReferenceError;}module.exports=caught&&trace==='';`,
 `let trace='',caught=false;function key(){trace=trace+'k';return 'x';}try{null[key()]+=(trace=trace+'wrong',1);}catch(error){caught=error instanceof TypeError;}module.exports=caught&&trace==='k';`,
 `let trace='',caught=false;try{undefined.x+=(trace='wrong',1);}catch(error){caught=error instanceof TypeError;}module.exports=caught&&trace==='';`,
 `let x=1;function f(){x+=eval('var x=10;2');return x;}const inside=f();module.exports=inside===10&&x===3;`,
 `let trace='';const right={valueOf:function(){trace='right';return 1;}};const f=function self(){const value=(self+=right);return typeof self==='function'&&typeof value==='string';};module.exports=f()&&trace==='right';`
];
programs.slice(0,-2).forEach((source,index)=>test('reference and default conversion ordering '+index,()=>{
 expect(compareModule(source).loaded).toMatchObject({value:true});
}));
test('captured eval reference follows Test262 despite the pinned native divergence',()=>{
 const source=programs[16];
 expect(normal(source.replace('module.exports=','const proof=')).value.scope.proof).toMatchObject({value:true});
 const observed=execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,['-e',source.replace('module.exports=inside===10&&x===3;',"process.stdout.write(JSON.stringify({inside,x}));")],{encoding:'utf8',timeout:10000,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}});
 // Node 24.21.0 re-resolves this reference after eval; the language contract
 // and complete Test262 A6.4_T1 require the initially captured environment.
 expect(JSON.parse(observed)).toEqual({inside:3,x:1});
});
// Named-function conversion itself remains outside the admitted object domain.
test('function conversion is an explicit reached boundary before writing its self binding',()=>{
 const [done,context]=run(`let trace='';const f=function self(){self+=(trace='rhs',1);};f();`);
 expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});expect(context.value.scope.trace).toMatchObject({value:'rhs'});
});
const primitivePairs=[['1','2'],['-0','-0'],['-0','0'],['0','-0'],['NaN','1'],['Infinity','-Infinity'],['Infinity','1'],['-Infinity','1'],['1.7976931348623157e308','1.7976931348623157e308'],['0.1','0.2'],['true','false'],['null','true'],['undefined','1'],['""','-0'],['1','"2"'],['"x"','null'],['false','"x"'],['""','undefined'],['""','NaN'],['""','Infinity']];
primitivePairs.forEach(([left,right])=>test('primitive addition and += '+left+' + '+right,()=>{
 const oracle=JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,['-e',`let x=${left};x+=${right};process.stdout.write(JSON.stringify({type:typeof x,text:String(x),negativeZero:Object.is(x,-0)}));`],{encoding:'utf8',timeout:10000,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}}));
 for(const source of [`let answer=${left};answer+=${right};`,`const answer=(${left})+(${right});`]){const value=normal(source).value.scope.answer as {type:string,value:any};expect({type:value.type,text:String(value.value),negativeZero:Object.is(value.value,-0)}).toEqual(oracle);}
}));
test('finite choices keep receiver/key/operand correlations and unrelated state',()=>{
 const context=normal(`const a={x:1,y:2},b={x:3,y:4};let target=flag?a:b;let key=flag?'x':'y';const prior=target[key];const unchanged=9;const result=(target[key]+=(target=flag?b:a,key='z',flag?2:3));const proof=flag?a.x===3&&b.y===4&&result===3:a.x===1&&b.y===7&&result===7;const unknown=result===3;`,{flag:ESBoolean()});
 expect(context.value.scope.proof).toMatchObject({value:true});expect(context.value.scope.unknown).toMatchObject({value:undefined});expect(context.value.scope.unchanged).toMatchObject({value:9});
});
test('symbolic numeric and Boolean additions retain proofs and open results',()=>{
 const context=normal(`let x=open;const prior=x;x+=1;const unknown=x===prior;let b=flag;b+=1;const proof=flag?b===2:b===1;`,{flag:ESBoolean(),open:ESNumber()});
 expect(context.value.scope.proof).toMatchObject({value:true});expect(context.value.scope.unknown).toMatchObject({value:undefined});
});
test('symbolic dense indexed += preserves saved key aliases and snapshots',()=>{
 const i=ESNumber();i.knowledge=[{kind:'integer',subject:i},{kind:'order',left:ESNumber(0),right:i,strict:false},{kind:'order',left:i,right:ESNumber(3),strict:false}];
 const a=symbolicNumberArray({minimumLength:0,maximumLength:4,element:ESNumber(1)});
 const context=normal(`let proof=true;if(i<a.length){const alias=a;a[i]=7;const old=a.slice();const index=i;const result=(a[i]+=(i=0,2));proof=result===9&&alias[index]===9&&old[index]===7;}`,{a,i});expect(context.value.scope.proof).toMatchObject({value:true});
});
test('custom primitive hooks stop after RHS effects and preserve normal and throw siblings',()=>{
 const exotic=Object.assign(ESObject(),{wellKnownSymbols:new Map([[toPrimitiveSymbol,ESFunction(function*(_self,_args,context){return tuple(ESNumber(7),context);})]])});
 const [done]=run(`let trace='',finished=false;const value={valueOf:function(){trace='convert';if(flag)return exotic;throw 7;},toString:function(){return exotic;}};let x=flag?exotic:1;try{x+=(trace='rhs',flag?2:({valueOf:function(){throw 7;}}));}finally{finished=true;}`,{flag:ESBoolean(),exotic});
 expect(isForkedCompletion(done)).toBe(true);if(!isForkedCompletion(done))throw Error('expected alternatives');expect(done.consequent[0]).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});expect(done.consequent[1].value.scope.trace).toMatchObject({value:'rhs'});expect(done.consequent[1].value.scope.finished).toMatchObject({value:false});expect(done.alternate[1].value.scope.finished).toMatchObject({value:true});
});
for(const exotic of [{type:'symbol'}, {type:'bigint'}, {}])test('unclassified primitive kinds do not fabricate a sum',()=>{
 const [done,context]=run(`let effect=0;let x=exotic;try{x+=(effect=1,2);}catch(error){effect=99;}`,{exotic});expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});expect(context.value.scope.effect).toMatchObject({value:1});
});
test('unknown string conversion stays symbolic rather than guessed concrete text',()=>{
 const context=normal(`let x='prefix';x+=open;const unknown=x==='prefixvalue';`,{open:ESString()});expect(context.value.scope.unknown).toMatchObject({value:undefined});
});

for(const count of [256,257])test('ordinary addition method lookup bounds actual traversal '+count,()=>{
 let input=ESObject({valueOf:ESFunction(function*(_self,_args,context){return tuple(ESNumber(2),context);})});
 for(let n=1;n<count;n++)input=Object.assign(ESObject(),{prototype:input});
 input.wellKnownSymbols=new Map([[toPrimitiveSymbol,Undefined]]);
 const [done,context]=run(`let trace='';const answer=(trace='evaluated',input+1);`,{input});
 if(count===256){expect(done===Undefined).toBe(true);expect(context.value.scope.answer).toMatchObject({value:3});}
 else expect(done).toMatchObject({type:'ExecutionBoundary',kind:'budget'});
 expect(context.value.scope.trace).toMatchObject({value:'evaluated'});
});
test('ordinary addition method lookup stops on unclassified prototype at reached read',()=>{
 const input=Object.assign(ESObject(),{prototype:{}});input.wellKnownSymbols=new Map([[toPrimitiveSymbol,Undefined]]);
 const [done,context]=run(`let trace='';const value=(trace='rhs',1)+input;`,{input});expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});expect(context.value.scope.trace).toMatchObject({value:'rhs'});
});
for(const replace of [false,true])test('ordinary fallback lookup observes effects and live own replacement '+replace,()=>{
 const input=Object.assign(ESObject(),{prototype:Object.assign(ESObject(),{unknownProperties:'partial conversion parent',modeledPrototype:true})});input.wellKnownSymbols=new Map([[toPrimitiveSymbol,Undefined]]);
 const [done,context]=run(`let trace='';input.valueOf=function(){trace='valueOf';${replace?"input.toString=function(){trace=trace+'-toString';return 'S';};":''}return {};};const value=input+1;`,{input});
 if(replace){expect(done===Undefined).toBe(true);expect(context.value.scope.value).toMatchObject({value:'S1'});expect(context.value.scope.trace).toMatchObject({value:'valueOf-toString'});}
 else{expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});expect(context.value.scope.trace).toMatchObject({value:'valueOf'});}
});

for(const kind of ['partial','cycle'])test('compound GetValue classified lookup stops before RHS '+kind,()=>{
 const input=ESObject();input.prototype=kind==='cycle'?input:Object.assign(ESObject(),{unknownProperties:'partial GetValue prototype',modeledPrototype:true});
 const [done]=run(`let trace='',value=flag?input:{x:2};try{value.x+=(trace='rhs',1);}catch(error){trace='caught';}`,{input,flag:ESBoolean()});
 expect(isForkedCompletion(done)).toBe(true);if(!isForkedCompletion(done))throw Error('expected alternatives');expect(done.consequent[0]).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});expect(done.consequent[1].value.scope.trace).toMatchObject({value:''});expect(done.alternate[0]===Undefined).toBe(true);expect(done.alternate[1].value.scope.trace).toMatchObject({value:'rhs'});
});
test('compound own GetValue does not inspect unused cyclic prototype',()=>{
 const input=ESObject({x:ESNumber(2)});input.prototype=input;const context=normal('const result=(input.x+=1);const proof=result===3&&input.x===3;',{input});expect(context.value.scope.proof).toMatchObject({value:true});
});
test('conditional own method does not prove absence on a partial object',()=>{
 const parent=ESObject({valueOf:ESFunction(function*(){throw Error('unmodeled own method cannot be bypassed');})});
 const input=Object.assign(ESObject({valueOf:ESFunction(function*(_self,_args,context){return tuple(ESNumber(2),context);})}),{unknownProperties:'partial own methods',modeledPrototype:true,prototype:parent});input.wellKnownSymbols=new Map([[toPrimitiveSymbol,Undefined]]);
 const flag=ESBoolean(),heap=new Map(nodeInitialExecutionContext.value.heap || []);heap.set(input,{properties:input.properties,presence:{valueOf:flag}});
 const [done]=evaluateCode('const result=input+1;',setVariablesInScope(ExecutionContext({...nodeInitialExecutionContext.value,heap}),{input,flag}));
 expect(isForkedCompletion(done)).toBe(true);if(!isForkedCompletion(done))throw Error('expected alternatives');expect(done.consequent[0]===Undefined).toBe(true);expect(done.consequent[1].value.scope.result).toMatchObject({value:3});expect(done.alternate[0]).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});
});

test('a null prototype alternative ends method lookup normally', () => {
  const flag = ESBoolean();
  const input = ESObject();
  input.wellKnownSymbols = new Map([[toPrimitiveSymbol, Undefined]]);
  const good = ESObject({ valueOf: ESFunction(function*(_self, _args, context) {
    return tuple(ESNumber(4), context);
  }) });
  input.prototype = selectValue(flag, ESNull, good, []);
  const context = normal(`let caught=false, sum;
    try { sum=input+1; } catch (e) { caught=e instanceof TypeError; }
    const proof=flag ? caught && sum===undefined : !caught && sum===5;`, {flag, input});
  expect(context.value.scope.proof).toMatchObject({value:true});
});

test('string addition preserves both spellings of a symbolic Boolean', () => {
  const context = normal(`let x='p'; x+=flag; const y=flag+'q';
    const proof=flag ? x==='ptrue' && y==='trueq' : x==='pfalse' && y==='falseq';
    const unknown=x==='ptrue';`, {flag:ESBoolean()});
  expect(context.value.scope.proof).toMatchObject({value:true});
  expect(context.value.scope.unknown).toMatchObject({value:undefined});
});
