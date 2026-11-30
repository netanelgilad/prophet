import { execFileSync } from 'child_process';
import { evaluateCode, nodeInitialExecutionContext, hasExecutionBoundary, isForkedCompletion, isExecutionBoundary } from '../src';
import { setVariablesInScope } from '../src/execution-context/ExecutionContext';
import { symbolicNumberArray, readSymbolicIndex, symbolicArrayRegion, getSymbolicArrayShape } from '../src/array/symbolic';
import { ESBoolean } from '../src/boolean/ESBoolean';
import { Any, ESNumber, TESNumber, Undefined, isThrownValue, ReturnValue, BreakValue, ContinueValue } from '../src/types';
import { mergeBranchResults } from '../src/execution-context/branches';
import { compareNumbers } from '../src/symbolic';
import { createConsoleModel } from '../src/node/console';
import { encodeGraph } from '../src/cli/graph';
import { assertPinnedNode } from './commonjs/oracle';
beforeAll(assertPinnedNode);
function bounded(lower=-10,upper=10,integer=false):TESNumber {
 const n=ESNumber();n.knowledge=[{kind:'finite',subject:n},
 {kind:'order',left:ESNumber(lower),right:n,strict:false},
 {kind:'order',left:n,right:ESNumber(upper),strict:false}];
 if(integer)n.knowledge=n.knowledge.concat({kind:'integer',subject:n});return n;
}
function array(minimumLength=3){return symbolicNumberArray({minimumLength,element:bounded()});}
function run(source:string,inputs:{[name:string]:Any}={a:array()}) {
 return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),...inputs}));
}
function prove(source:string,inputs?:{[name:string]:Any}) {
 const [completion,context]=run(source,inputs);expect(hasExecutionBoundary(completion)).toBe(false);expect(completion).toBe(Undefined);
 expect(context.value.scope.proof).toMatchObject({type:"boolean"});
 expect((context.value.scope.proof as ReturnType<typeof ESBoolean>).value).toBe(true);return context;
}
const contracts=[
 `const alias=a;const before=a.slice();const old=a[0];const next=a[1];const length=a.length;
 a[0]=99;const proof=alias===a && alias[0]===99 && a[0]>10 && before[0]===old &&
 before[0]<=10 && before[1]===next && a[1]===next && a.length===length;`,
 `const before=a.slice(1);const old=before[0];a[1]=99;const after=a.slice(1);
 before[0]=-99;const proof=a[1]===99 && after[0]===99 && before[0]===-99 &&
 old>=-10 && old<=10 && a[2]===before[1] && a[2]===after[1];`,
 `const tail=a.slice(1);const second=a[1];tail[0]=99;const proof=tail[0]===99 &&
 a[1]===second && a[1]<=10 && a[2]===tail[1];`,
 `const old=a.slice();a[0]=99;const middle=a.slice();a[0]=-99;
 const proof=a[0]===-99 && middle[0]===99 && old[0]<=10 && old[0]>=-10 && a[1]===old[1];`,
 `const old=a[0];if(flag)a[0]=99;else a[1]=-99;
 const proof=flag?a[0]===99 && a[1]<=10:a[0]===old && a[1]===-99;`,
 `let calls=0;const old=a[0];function rhs(){calls=calls+1;throw 42;}
 let caught=false;try{a[0]=rhs();}catch(e){caught=e===42;}
 const proof=caught && calls===1 && a[0]===old;`
];
contracts.forEach((source,index)=>test(`review: persistent sequence contract ${index}`,()=>{prove(source);}));
test('review: concrete controls execute original contracts for both branch choices',()=>{
 for(const source of contracts)for(const flag of [false,true])for(const values of [[-10,0,10],[1,1,1,1]]){
 const output=execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,['-e',
 `const flag=${flag},a=${JSON.stringify(values)};${source};process.stdout.write(String(proof));`],
 {encoding:'utf8',timeout:10000,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}});expect(output).toBe('true');
 }
});
test('review: symbolic stored values keep alias identity without retaining base bounds',()=>{
 const value=bounded(20,30),a=array();const after=prove(`const old=a.slice();a[0]=value;
 const proof=a[0]===value && a[0]>=20 && old[0]<=10 && a[1]===old[1];
 const unknown=a[0]===25;`,{a,value});expect(after.value.scope.unknown).toMatchObject({value:undefined});
});
test('review: a prior context and a different array remain independent',()=>{
 const a=array(),b=array();const initial=setVariablesInScope(nodeInitialExecutionContext,{a,b});
 const old=readSymbolicIndex(a,0,initial);const [completion,changed]=evaluateCode('a[0]=99;',initial);
 expect(completion).toBe(Undefined);expect(readSymbolicIndex(a,0,initial)).toBe(old);
 expect(readSymbolicIndex(a,0,changed)).toMatchObject({value:99});
 expect(compareNumbers(readSymbolicIndex(b,0,changed) as TESNumber,ESNumber(10),'<=',changed.value.knowledge).value).toBe(true);
});
test('review: arbitrary proved-present symbolic reads retain the stored-position alternative',()=>{
 const a=array(101),index=bounded(0,100,true);
 prove(`const before=a.slice();a[0]=99;const value=a[index];
 const proof=index===0?value===99:value===before[index];`,{a,index});
});
test('review: changed sequence cannot retain the original collection identity',()=>{
 const a=array(),original=symbolicArrayRegion(a,nodeInitialExecutionContext)!;
 const [completion,after]=run('a[0]=99;',{a});expect(completion).toBe(Undefined);
 const current=symbolicArrayRegion(a,after);
 expect(!current || current.id!==original.id).toBe(true);
});
test('review: earlier read and later stored value do not become equal through shared caches',()=>{
 const result=prove('const old=a[0];a[0]=99;const proof=old!==a[0];const unknown=a[1]===a[2];');
 expect(result.value.scope.unknown).toMatchObject({value:undefined});
});
test('review: shifted symbolic reads distinguish store hits from unchanged base positions',()=>{
 const a=array(103),index=bounded(0,100,true);
 prove(`const before=a.slice(2);a[2]=99;const tail=a.slice(2);const value=tail[index];
 const proof=index===0?value===99:value===before[index];`,{a,index});
});
const recursive=`function reduce(a){if(a.length===1)return a[0];const rest=reduce(a.slice(1));return a[0]<rest?a[0]:rest;}`;
test('review: old collection bounds remain usable only on unchanged elements',()=>{
 const [completion,after]=run(recursive+`const old=reduce(a);a[0]=-99;
 const stale=old<=a[0];const retained=old<=a[1];`);
 expect(completion).toBe(Undefined);expect(after.value.scope.stale).not.toMatchObject({value:true});
 expect(after.value.scope.retained).toMatchObject({value:true});
});
test('review: prior cached recursive summaries cannot summarize changed templates',()=>{
 const [completion,after]=run(recursive+`const old=reduce(a);a[0]=-99;let reached=0;
 const changed=reduce(a);reached=1;`);
 expect(hasExecutionBoundary(completion)).toBe(true);expect(after.value.scope.reached).toMatchObject({value:0});
});
test('review: loop summaries cannot re-use immutable element contracts on updated snapshots',()=>{
 const [completion,after]=run(`a[0]=-99;let reached=0;let best=a[0];
 for(let i=1;i<a.length;i++){if(a[i]<best)best=a[i];}reached=1;`);
 expect(hasExecutionBoundary(completion)).toBe(true);expect(after.value.scope.reached).toMatchObject({value:0});
});
test('review: numeric stores preserve NaN infinity and signed zero without base-template pollution',()=>{
 prove(`const before=a.slice();a[0]=NaN;a[1]=-0;a[2]=Infinity;
 const proof=a[0]!==a[0] && 1/a[1]===-Infinity && a[2]===Infinity &&
 before[0]>=-10 && before[1]>=-10 && before[2]<=10;`);
});
for(const scenario of ['unproved','length','nonnumeric'])test(`review: ${scenario} store boundary retains RHS effects and original state`,()=>{
 const a=array(scenario==='unproved'?0:3),initial=setVariablesInScope(nodeInitialExecutionContext,{a});
 const statement=scenario==='length'?'a.length=(rhs=1,2)':scenario==='nonnumeric'?'a[0]=(rhs=1,"value")':'a[0]=(rhs=1,99)';
 const [completion,after]=evaluateCode(`let rhs=0;let caught=false;try{${statement};}catch(e){caught=true;}`,initial);
 expect(hasExecutionBoundary(completion)).toBe(true);expect(after.value.scope.rhs).toMatchObject({value:1});
 expect(after.value.scope.caught).toMatchObject({value:false});
 expect(getSymbolicArrayShape(a,after)).toBe(getSymbolicArrayShape(a,initial));
});
test('review: unsupported receiver hook never executes during a symbolic store',()=>{
 const a=array();let calls=0;a.propertyAccess={read(){return undefined;},write(){calls++;return undefined;}};
 const [completion,after]=run('let rhs=0;a[0]=(rhs=1,99);',{a});
 expect(hasExecutionBoundary(completion)).toBe(true);expect(calls).toBe(0);
 expect(after.value.scope.rhs).toMatchObject({value:1});expect(after.value.heap && after.value.heap.get(a)).toBeUndefined();
});
test('review: graph serializes current heap stores beside the original captured slice',()=>{
 const a=array();const [completion,after]=run('const before=a.slice();a[0]=99;',{a});expect(completion).toBe(Undefined);
 const current=getSymbolicArrayShape(a,after)!,old=getSymbolicArrayShape(after.value.scope.before,after)!;
 const graph=encodeGraph({state:after,a,current,old});
 const node=(ref:any):any=>graph.nodes.find(entry=>entry.id===ref.ref);
 const field=(ref:any,name:string):any=>node(ref).entries.find((entry:any)=>entry[0]===name)[1];
 expect(graph.roots.current).not.toEqual(graph.roots.old);
 const currentSequence=field(graph.roots.current,'sequence'),oldSequence=field(graph.roots.old,'sequence');
 expect(currentSequence).not.toEqual(oldSequence);expect(field(currentSequence,'base')).toEqual(oldSequence);
 const stores=node(field(currentSequence,'stores'));expect(stores.kind).toBe('array');expect(stores.entries).toHaveLength(1);
 expect(stores.entries[0][0]).toBe('0');const store=stores.entries[0][1];
 expect(field(field(store,'index'),'value')).toBe(0);expect(field(store,'offset')).toBe(0);
 expect(field(field(store,'value'),'value')).toBe(99);expect(field(field(store,'guard'),'value')).toBe(true);
 const heap=node(field(graph.roots.state,'heap'));const entry=heap.entries.find((e:any)=>e[0].ref===(graph.roots.a as any).ref);
 expect(field(entry[1],'symbolicArray')).toEqual(graph.roots.current);
});
test('review: store budget counts distinct positions and preserves earlier writes at the boundary',()=>{
 const a=array(129),prefix=Array.from({length:128},(_,i)=>`a[${i}]=99;`).join('');
 const [completion,after]=run(prefix+'a[0]=100;let rhs=0;a[128]=(rhs=1,101);',{a});
 expect(hasExecutionBoundary(completion)).toBe(true);expect(after.value.scope.rhs).toMatchObject({value:1});
 expect(readSymbolicIndex(a,0,after)).toMatchObject({value:100});
 expect(readSymbolicIndex(a,127,after)).toMatchObject({value:99});
 expect(compareNumbers(readSymbolicIndex(a,128,after) as TESNumber,ESNumber(10),'<=',after.value.knowledge).value).toBe(true);
});
test('review: over-budget conditional union preserves both reached stores and effects',()=>{
 const a=array(160),left=Array.from({length:80},(_,i)=>`a[${i}]=99;`).join('');
 const right=Array.from({length:80},(_,i)=>`a[${i+80}]=-99;`).join(''),consoleModel=createConsoleModel();
 const [completion]=run(`let reached=0;console.log('before');if(flag){${left}console.log('left');reached=1;}
 else{${right}console.log('right');reached=2;}reached=3;`,{a,console:consoleModel.module});
 expect(isForkedCompletion(completion)).toBe(true);if(!isForkedCompletion(completion))throw Error('missing reached fork');
 expect(completion.state).toBe('partial');
 for(const [branch,context] of [completion.consequent,completion.alternate]) {
  expect(isExecutionBoundary(branch)).toBe(true);
  const marker=(context.value.scope.reached as TESNumber).value;expect([1,2]).toContain(marker);
  expect(readSymbolicIndex(a,marker===1?0:80,context)).toMatchObject({value:marker===1?99:-99});
  const unchanged=readSymbolicIndex(a,marker===1?80:0,context) as TESNumber;
  expect(compareNumbers(unchanged,ESNumber(10),'<=',context.value.knowledge).value).toBe(true);
  expect(consoleModel.inspectOutput(context).map(path=>path.chunks.map(chunk=>chunk.value))).toEqual([['before\n',marker===1?'left\n':'right\n']]);
 }
});
test('review: stored numeric input metadata is unchanged by selected reads',()=>{
 const a=array(101),index=bounded(0,100,true),value=bounded(20,30);
 const facts=value.knowledge,expression=value.expression;
 prove(`a[0]=value;const selected=a[index];const proof=index===0?selected===value:selected<=10;`,{a,index,value});
 expect(value.knowledge).toBe(facts);expect(value.expression).toBe(expression);
});
for(const bothThrow of [false,true])test(`review: oversized join preserves known guest throws (${bothThrow?'both':'one'} branch)`,()=>{
 const a=array(160),left=Array.from({length:80},(_,i)=>`a[${i}]=99;`).join('');
 const right=Array.from({length:80},(_,i)=>`a[${i+80}]=-99;`).join('');
 const [completion]=run(`if(flag){${left}throw 42;}else{${right}${bothThrow?'throw 43;':''}}`,{a});
 expect(isForkedCompletion(completion)).toBe(true);if(!isForkedCompletion(completion))throw Error('missing conditional outcomes');
 const branches=[completion.consequent,completion.alternate],thrown=branches.filter(([value])=>isThrownValue(value));
 expect(thrown).toHaveLength(bothThrow?2:1);expect(hasExecutionBoundary(completion)).toBe(!bothThrow);
 for(const [value,context] of thrown){
  if(!isThrownValue(value))throw Error('missing throw');
  const number=(value.value as TESNumber).value;expect([42,43]).toContain(number);
  expect(context.value.uncaught).toMatchObject({value:number});
  expect(readSymbolicIndex(a,number===42?0:80,context)).toMatchObject({value:number===42?99:-99});
 }
});
for(const kind of ['return','break','continue'])test(`review: oversized join retains ${kind} completions before their enclosing control consumes them`,()=>{
 const a=array(160),flag=ESBoolean(),base=setVariablesInScope(nodeInitialExecutionContext,{a,flag});
 const left=Array.from({length:80},(_,i)=>`a[${i}]=99;`).join('');
 const right=Array.from({length:80},(_,i)=>`a[${i+80}]=-99;`).join('');
 const [,yes]=evaluateCode(left,base),[,no]=evaluateCode(right,base);
 const abrupt=kind==='return'?ReturnValue(ESNumber(7)):kind==='break'?BreakValue():ContinueValue();
 const [completion]=mergeBranchResults(flag,base,[abrupt,yes],[abrupt,no]);
 expect(isForkedCompletion(completion)).toBe(true);if(!isForkedCompletion(completion))throw Error('missing abrupt fork');
 expect(hasExecutionBoundary(completion)).toBe(false);expect(completion.consequent[0]).toBe(abrupt);expect(completion.alternate[0]).toBe(abrupt);
 expect(readSymbolicIndex(a,0,completion.consequent[1])).toMatchObject({value:99});
 expect(readSymbolicIndex(a,80,completion.alternate[1])).toMatchObject({value:-99});
});
test('review: own presence is true for dense symbolic positions before and after stores',()=>{
 prove(`const before=a.hasOwnProperty('0');a[0]=99;
 const proof=before && a.hasOwnProperty('0') && a.hasOwnProperty('1') &&
 !a.hasOwnProperty('01') && !a.hasOwnProperty('-0') && !a.hasOwnProperty('4294967295');`);
});
test('review: own presence retains present uncertain and absent length domains',()=>{
 const a=symbolicNumberArray({minimumLength:2,maximumLength:4,element:bounded()});
 const result=prove(`const uncertain=a.hasOwnProperty('2');
 const proof=a.hasOwnProperty('1') && !a.hasOwnProperty('4') &&
 (a.length>2?a.hasOwnProperty('2'):!a.hasOwnProperty('2'));`,{a});
 expect(result.value.scope.uncertain).toMatchObject({value:undefined});
});
test('review: slices and conditional stores retain view-relative own presence',()=>{
 const a=symbolicNumberArray({minimumLength:2,maximumLength:4,element:bounded()});
 const result=prove(`const before=a.slice(1);if(flag)a[1]=99;const after=a.slice(1);
 const uncertain=after.hasOwnProperty('1');
 const proof=before.hasOwnProperty('0') && after.hasOwnProperty('0') && !after.hasOwnProperty('3') &&
 (a.length>2?after.hasOwnProperty('1'):!after.hasOwnProperty('1'));`,{a});
 expect(result.value.scope.uncertain).toMatchObject({value:undefined});
});
test('review: guarded stores do not create own indices on the absent branch',()=>{
 const a=symbolicNumberArray({minimumLength:0,maximumLength:4,element:bounded()});
 const result=prove(`if(a.length>0)a[0]=99;const uncertain=a.hasOwnProperty('0');
 const proof=a.length>0?a.hasOwnProperty('0') && a[0]===99:!a.hasOwnProperty('0');`,{a});
 expect(result.value.scope.uncertain).toMatchObject({value:undefined});
});
test('review: dense and sliced own presence matches pinned Node across empty and nonempty controls',()=>{
 for(let length=0;length<=4;length++) {
  const actual=JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,['-e',
   `const a=[1,2,3,4].slice(0,${length});const before=a.slice(1);if(a.length>0)a[0]=99;const after=a.slice(1);
   process.stdout.write(JSON.stringify([a.hasOwnProperty('0'),before.hasOwnProperty('0'),a.hasOwnProperty('2'),after.hasOwnProperty('1'),a.hasOwnProperty('length'),a.hasOwnProperty('01')]));`],
   {encoding:'utf8',timeout:10000,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}}));
  expect(actual).toEqual([length>0,length>1,length>2,length>2,true,false]);
 }
});
test('review: clipped slices retain presence proofs from their own length guards',()=>{
 const a=symbolicNumberArray({minimumLength:0,maximumLength:5,element:bounded()});
 prove(`const t=a.slice(1);let proof=true;if(t.length>1){proof=t.hasOwnProperty('1');}
 else{proof=!t.hasOwnProperty('1');}`,{a});
});
test('review: unsupported own-presence hooks remain a boundary after key effects',()=>{
 const a=array();let calls=0;a.propertyAccess={read(){calls++;return undefined;},write(){calls++;return undefined;}};
 const [completion,after]=run(`let effect=0;const present=Object.prototype.hasOwnProperty.call(a,(effect=1,'0'));`,{a});
 expect(hasExecutionBoundary(completion)).toBe(true);expect(calls).toBe(0);expect(after.value.scope.effect).toMatchObject({value:1});
});
test('review: an own-presence guard authorizes a clipped-view store and read',()=>{
 const a=symbolicNumberArray({minimumLength:0,maximumLength:5,element:bounded()});
 prove(`const t=a.slice(1);let proof=true;if(t.hasOwnProperty('0')){t[0]=99;proof=t[0]===99;}else{proof=t[0]===undefined;}`,{a});
});
test('review: an own-presence guard excludes undefined from a clipped-view read',()=>{
 const a=symbolicNumberArray({minimumLength:0,maximumLength:5,element:bounded()});
 prove(`const t=a.slice(1);let proof=true;if(t.hasOwnProperty('0')){proof=t[0]>=-10 && t[0]<=10;}else{proof=t[0]===undefined;}`,{a});
});
