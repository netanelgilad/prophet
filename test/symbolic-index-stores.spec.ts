import {execFileSync} from 'child_process';
import {evaluateCode,hasExecutionBoundary,nodeInitialExecutionContext} from '../src';
import {setVariablesInScope} from '../src/execution-context/ExecutionContext';
import {symbolicNumberArray} from '../src/array/symbolic';
import {Any,ESNumber,TESNumber,Undefined} from '../src/types';
import {ESBoolean} from '../src/boolean/ESBoolean';
import {assertPinnedNode} from './commonjs/oracle';
beforeAll(assertPinnedNode);
function integer(low=0,high=3):TESNumber {const n=ESNumber();n.knowledge=[{kind:'integer',subject:n},
 {kind:'order',left:ESNumber(low),right:n,strict:false},{kind:'order',left:n,right:ESNumber(high),strict:false}];return n;}
function array(){const element=ESNumber();element.knowledge=[{kind:'finite',subject:element},
 {kind:'order',left:ESNumber(-10),right:element,strict:false},{kind:'order',left:element,right:ESNumber(10),strict:false}];
 return symbolicNumberArray({minimumLength:0,maximumLength:5,element});}
function run(source:string,extra:{[key:string]:Any}={}) {return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,{a:array(),b:array(),i:integer(),j:integer(),flag:ESBoolean(),...extra}));}
const sources=[
 `const alias=a,old=a.slice();let proof=true;if(i<a.length){const prior=a[i],length=a.length;const assigned=(a[i]=99);proof=assigned===99 && alias[i]===99 && old[i]===prior && a.length===length;}`,
 `let proof=true;if(i<a.length && j<a.length){a[i]=99;a[j]=88;proof=a[j]===88 && (i===j?a[i]===88:a[i]===99);}`,
 `const before=a.slice(),tail=a.slice(1);let proof=true;if(i+1<a.length){if(flag)tail[i]=99;const saved=tail.slice();tail[i]=88;proof=tail[i]===88 && a[i+1]===before[i+1] && (flag?saved[i]===99:saved[i]===before[i+1]);}`,
 `let proof=true;if(i<a.length){a[i]=99;proof=i===0?a[0]===99:a[i]===99;}`,
 `let proof=true;if(i+1<a.length){a[i+1]=99;proof=a[1+i]===99;}`,
 `let proof=true;if(i<a.length && j<a.length){const key=i;a[i]=(i=j,99);proof=a[key]===99;}`,
 `let proof=true;if(i<a.length){const original=a;a[i]=(a=b,99);proof=original[i]===99 && a===b;}`,
 `let proof=true;if(i<a.length && j<a.length){a[i]=(a[j]=7,99);proof=a[i]===99 && (i===j?a[j]===99:a[j]===7);}`,
 `let proof=true;if(i<a.length){const old=a[i];try{a[i]=(()=>{throw 7;})();}catch(e){}proof=a[i]===old;}`,
 `let proof=true;if(i<a.length && j<a.length){if(flag)a[i]=99;else a[j]=88;proof=flag?a[i]===99:a[j]===88;}`
];
sources.forEach((source,index)=>test('persistent symbolic-index store '+index,()=>{
 const [completion,context]=run(source);expect(hasExecutionBoundary(completion)).toBe(false);expect(completion).toBe(Undefined);
 expect(context.value.scope.proof).toMatchObject({value:true});
}));
test('pinned Node enumerates guard, alias, branch and overwrite witnesses inside the domain',()=>{
 const result=execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,['-e',`
 const sources=${JSON.stringify(sources)};let count=0;
 for(const source of sources)for(let length=0;length<=5;length++)for(let i=0;i<=3;i++)for(let j=0;j<=3;j++)for(const flag of [false,true]){
 const proof=Function('a','b','i','j','flag',source+';return proof;')([-10,0,10,-5,5].slice(0,length),[1,2,3,4,5],i,j,flag);if(!proof)throw Error(source);count++;
 }process.stdout.write(String(count));`],{encoding:'utf8',timeout:10000,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}});
 expect(result).toBe(String(sources.length*6*4*4*2));
});
test('new reads may hit a store while saved reads retain immutable bounds',()=>{
 const [completion,context]=run('let proof=true;let unknown=true;if(i<a.length && j<a.length){const old=a[j];a[i]=99;proof=old<=10;unknown=a[j]<=10;}');
 expect(completion).toBe(Undefined);expect(context.value.scope.proof).toMatchObject({value:true});expect(context.value.scope.unknown).toMatchObject({value:undefined});
});
test('unproved presence retains reached RHS effects',()=>{
 const [completion,context]=run('let effect=0;a[i]=(effect=1);');expect(hasExecutionBoundary(completion)).toBe(true);expect(context.value.scope.effect).toMatchObject({value:1});
});
test('distinct no-id numeric inputs retain separate storage positions',()=>{
 const i=integer(),j=integer();delete i.id;delete j.id;
 const [completion,context]=run('let proof=true;let unknown=true;if(i<a.length && j<a.length){a[i]=99;a[j]=88;proof=i===j?a[i]===88:a[i]===99;unknown=a[i]===88;}',{i,j});
 expect(completion).toBe(Undefined);expect(context.value.scope.proof).toMatchObject({value:true});expect(context.value.scope.unknown).toMatchObject({value:undefined});
});
test('repeated writes to the same shifted symbolic key preserve overwrite capacity',()=>{
 const writes=Array.from({length:140},(_,n)=>`tail[i]=${n};`).join('');
 const [completion,context]=run(`const tail=a.slice(1);let proof=true;if(i+1<a.length){${writes}proof=tail[i]===139;}`);
 expect(completion).toBe(Undefined);expect(context.value.scope.proof).toMatchObject({value:true});
});
test('reconstructed equivalent symbolic keys preserve overwrite capacity',()=>{
 const writes=Array.from({length:140},(_,n)=>`a[${n%2?'1+i':'i+1'}]=${n};`).join('');
 const [completion,context]=run(`let proof=true;if(i+1<a.length){${writes}proof=a[i+1]===139;}`);
 expect(hasExecutionBoundary(completion)).toBe(false);expect(completion).toBe(Undefined);
 expect(context.value.scope.proof).toMatchObject({value:true});
});
