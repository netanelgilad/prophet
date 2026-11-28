import { execFileSync } from 'child_process';
import { evaluateCode, hasExecutionBoundary, nodeInitialExecutionContext } from '../src';
import { setVariablesInScope } from '../src/execution-context/ExecutionContext';
import { symbolicNumberArray } from '../src/array/symbolic';
import { ESBoolean } from '../src/boolean/ESBoolean';
import { Any, ESNumber, TESNumber, Undefined } from '../src/types';
import { assertPinnedNode } from './commonjs/oracle';

beforeAll(assertPinnedNode);
function finite():TESNumber { const x=ESNumber();x.knowledge=[{kind:'finite',subject:x},
 {kind:'order',left:ESNumber(-10),right:x,strict:false},{kind:'order',left:x,right:ESNumber(10),strict:false}];return x; }
function input(minimumLength=2) {return symbolicNumberArray({minimumLength,element:finite()});}
function run(source:string,values:{[name:string]:Any}={a:input(),flag:ESBoolean(),x:finite()}) {
 return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,values));
}
function prove(source:string) { const [completion,context]=run(source);expect(completion).toBe(Undefined);
 expect(context.value.scope.proof).toMatchObject({value:true}); }
const sources=[
 `const alias=a;const before=a.slice();const length=a.length;const first=a[0];a[0]=99;
 const proof=alias===a && alias[0]===99 && a.length===length && before[0]===first && a[1]===before[1] && a[0]>10;`,
 `const old=a.slice();a[1]=25;const newer=a.slice();const suffix=a.slice(1);a[1]=30;suffix[0]=40;
 const proof=old[1]<=10 && newer[1]===25 && a[1]===30 && suffix[0]===40 && a[0]===old[0];`,
 `const old=a[0];if(flag)a[0]=99;else a[1]=88;
 const proof=flag?a[0]===99 && a[1]<=10:a[0]===old && a[1]===88;`,
 `const old=a.slice();a[0]=x;a[1]=x;const assigned=(a[0]=17);
 const proof=assigned===17 && a[0]===17 && a[1]===x && old[0]<=10;`,
 `const alias=a;const old=a.slice();if(flag)a[0]=99;const copy=a.slice();a[0]=33;
 const proof=a[0]===33 && alias[0]===33 && old[0]<=10 && (flag?copy[0]===99:copy[0]===old[0]);`
];
sources.forEach((source,i)=>test('persistent unknown-length store contract '+i,()=>prove(source)));
test('all branches agree with independent pinned Node concrete executions',()=>{
 for(const source of sources)for(const flag of [false,true])for(const a of [[-2,7],[1,9,4,2]]){
 expect(execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,['-e',
 `const a=${JSON.stringify(a)},flag=${flag},x=5;${source};process.stdout.write(String(proof));`],
 {encoding:'utf8',timeout:10000,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}})).toBe('true');
 }
});
test('an unrelated input value stays unknown after a concrete overwrite',()=>{
 const [completion,context]=run('a[0]=99;const unknown=a[1]===5;');expect(completion).toBe(Undefined);
 expect(context.value.scope.unknown).toMatchObject({value:undefined});
});
test('guarded presence authorizes a store without narrowing the input domain',()=>{
 const [completion,context]=run('let proof=true;if(a.length>0){a[0]=99;proof=a[0]===99;}',{a:input(0)});
 expect(completion).toBe(Undefined);expect(context.value.scope.proof).toMatchObject({value:true});
});
test('unproved presence remains an explicit boundary after RHS effects',()=>{
 const [completion,context]=run('let effect=0;a[0]=(effect=1);',{a:input(0)});
 expect(hasExecutionBoundary(completion)).toBe(true);expect(context.value.scope.effect).toMatchObject({value:1});
});

test('symbolic indexed reads select a stored value without stale element bounds',()=>{
 const i=ESNumber();i.knowledge=[{kind:'integer',subject:i},{kind:'order',left:ESNumber(0),right:i,strict:false},
 {kind:'order',left:i,right:ESNumber(1),strict:false}];
 const [completion,context]=run('const old=a.slice();a[0]=99;const value=a[i];const proof=i===0?value===99:value===old[i];const bound=value<=10;', {a:input(),i});
 expect(completion).toBe(Undefined);expect(context.value.scope.proof).toMatchObject({value:true});
 expect(context.value.scope.bound).toMatchObject({value:undefined});
});

test('equivalent shifted root-length guards retain an explicit precision boundary for symbolic reads',()=>{
 const i=ESNumber();i.knowledge=[{kind:'integer',subject:i},{kind:'order',left:ESNumber(0),right:i,strict:false},
 {kind:'order',left:i,right:ESNumber(3),strict:false}];
 const a=symbolicNumberArray({minimumLength:0,maximumLength:5,element:finite()});
 const [completion,context]=run('const t=a.slice(1);let proof=true;if(i+1<a.length){proof=t[i]>=-10 && t[i]<=10;}',{a,i});
 // The intended proof is true, but equivalent safe-integer guard reuse is
 // still incomplete. Keep this original domain and the explicit unfinished
 // result; this is a precision regression fixture, not a semantic unknown.
 expect(hasExecutionBoundary(completion)).toBe(true);
 const messages=(value:any):string[]=>value.type==='ForkedCompletion'?
  messages(value.consequent[0]).concat(messages(value.alternate[0])):
  value.type==='ExecutionBoundary'?[value.message]:[];
 expect(messages(completion)).toContain('Symbolic indexed read: index presence in the actual view length is unproved');
 expect(context.value.scope.i).toBe(i);
 const native=execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,['-e',`
 let proof=true;for(let length=0;length<=5;length++)for(let i=0;i<=3;i++){
 const a=[-10,0,10,-5,5].slice(0,length),t=a.slice(1);
 if(i+1<a.length)proof=proof && t[i]>=-10 && t[i]<=10;
 }process.stdout.write(String(proof));`],{encoding:'utf8',timeout:10000,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}});
 expect(native).toBe('true');
});
