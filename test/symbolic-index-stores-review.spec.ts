import {execFileSync} from 'child_process';
import {evaluateCode,nodeInitialExecutionContext,hasExecutionBoundary,isForkedCompletion,isExecutionBoundary} from '../src';
import {setVariablesInScope} from '../src/execution-context/ExecutionContext';
import {symbolicNumberArray,getSymbolicArrayShape,readSymbolicIndex,symbolicArrayRegion,mergeSymbolicArrayStores,SymbolicArrayStoreJoinError} from '../src/array/symbolic';
import {Any,ESNumber,TESNumber,TESBoolean,Undefined} from '../src/types';
import {ESBoolean} from '../src/boolean/ESBoolean';
import {encodeGraph} from '../src/cli/graph';
import {mergeBranchResults} from '../src/execution-context/branches';
import {assertPinnedNode} from './commonjs/oracle';
beforeAll(assertPinnedNode);
function number(lo=-10,hi=10,integer=false):TESNumber {
 const n=ESNumber();n.knowledge=[{kind:'finite',subject:n},{kind:'order',left:ESNumber(lo),right:n,strict:false},
 {kind:'order',left:n,right:ESNumber(hi),strict:false}];
 if(integer)n.knowledge=n.knowledge.concat({kind:'integer',subject:n});return n;
}
function array(minimumLength=4,maximumLength=5){return symbolicNumberArray({minimumLength,maximumLength,element:number()});}
function inputs(){return {a:array(),b:array(),i:number(0,3,true),j:number(0,3,true),flag:ESBoolean(),other:ESBoolean()};}
function run(source:string,values:{[name:string]:Any}=inputs()){
 return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,values));
}
function prove(source:string,values?:{[name:string]:Any}){
 const [completion,context]=run(source,values);expect(hasExecutionBoundary(completion)).toBe(false);expect(completion).toBe(Undefined);
 expect((context.value.scope.proof as ReturnType<typeof ESBoolean>).value).toBe(true);return context;
}
const contracts=[
 'const length=a.length,alias=a;const result=(a[i]=99);const proof=result===99 && alias[i]===99 && a.length===length;',
 'const before=a.slice();const old=a[i];a[i]=99;const after=a.slice();a[i]=-99;const proof=a[i]===-99 && before[i]===old && old<=10 && after[i]===99;',
 'const before=a.slice();a[i]=99;a[j]=-99;const proof=i===j?a[i]===-99:a[i]===99;',
 'const old=a[0];a[i]=99;const proof=i===0?a[0]===99:a[0]===old;',
 'a[0]=99;a[i]=-99;const proof=i===0?a[0]===-99:a[0]===99;',
 'a[i]=99;a[0]=-99;const proof=i===0?a[i]===-99:a[i]===99;',
 'const captured=i;a[i]=(i=j,99);const proof=a[captured]===99;',
 'const captured=a;a[i]=(a=b,99);const proof=captured[i]===99 && a[i]<=10;',
 'a[i]=(a[j]=7,99);const proof=a[i]===99 && (i===j?a[j]===99:a[j]===7);',
 'let calls=0;function rhs(){calls=calls+1;return 99;}a[i]=rhs();const proof=calls===1 && a[i]===99;',
 'const old=a[i];let caught=false;try{a[i]=(a[j]=7,missing());}catch(e){caught=true;}const proof=caught && (i===j?a[i]===7:a[i]===old);',
 'if(flag){if(other)a[i]=99;else a[j]=-99;}else a[0]=77;const proof=flag?(other?a[i]===99:a[j]===-99):a[0]===77;',
 'if(flag)a[i]=99;else a[j]=-99;a[i]=77;const proof=a[i]===77 && (i===j?true:flag?true:a[j]===-99);',
 'const tail=a.slice(1),old=a[1+i];tail[i]=99;const proof=tail[i]===99 && a[1+i]===old;',
 'a[i+1]=99;const tail=a.slice(1);const proof=tail[i]===99 && a[1+i]===99;',
];
contracts.forEach((source,index)=>test('review symbolic store contract '+index,()=>{
 const values=inputs();if(index>=13){values.a=array(5,6);values.i=number(0,3,true);}prove(source,values);
}));
test('review original zero-length domain supports stores only on the guarded path',()=>{
 prove('let proof=true;if(i<a.length){a[i]=99;proof=a[i]===99;}',{...inputs(),a:array(0,5)});
});
test('review nested guards retain view presence after joining',()=>{
 prove('const t=a.slice(1);let proof=true;if(i+1<a.length){if(flag)t[i]=99;else t[i]=-99;proof=flag?t[i]===99:t[i]===-99;}',{...inputs(),a:array(0,5)});
});
test('review fresh read has no stale template facts and different positions stay unknown',()=>{
 const context=prove('const old=a[i];a[i]=99;const proof=old<=10 && a[i]>10;const unknown=a[j]<=10;');
 expect((context.value.scope.unknown as ReturnType<typeof ESBoolean>).value).toBeUndefined();
});
test('review previous context and immutable collection region survive independently',()=>{
 const values=inputs(),base=setVariablesInScope(nodeInitialExecutionContext,values),old=readSymbolicIndex(values.a,values.i,base);
 const [completion,after]=evaluateCode('a[i]=99;',base);expect(completion).toBe(Undefined);
 expect(readSymbolicIndex(values.a,values.i,base)).toBe(old);expect(readSymbolicIndex(values.a,values.i,after)).toMatchObject({value:99});
 expect(symbolicArrayRegion(values.a,base)).toBeDefined();expect(symbolicArrayRegion(values.a,after)).toBeUndefined();
 expect(getSymbolicArrayShape(values.a,base)!.sequence).not.toBe(getSymbolicArrayShape(values.a,after)!.sequence);
});
test('review unsupported index retains RHS effects before refusing the store',()=>{
 const [completion,context]=run('let calls=0;function rhs(){calls=calls+1;return 99;}a[i]=rhs();',{...inputs(),i:number(-1,0,true)});
 expect(hasExecutionBoundary(completion)).toBe(true);expect(context.value.scope.calls).toMatchObject({value:1});
});
test('review pinned Node controls for original interpreted contracts',()=>{
 const source=JSON.stringify(contracts);
 const output=execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,['-e',`
 const contracts=${source};let count=0;
 for(const source of contracts)for(const flag of [false,true])for(const other of [false,true])for(const i of [0,1,3])for(const j of [0,1,3]){
 const check=Function('a','b','i','j','flag','other',source+'return proof;');
 if(!check([-10,0,10,-5,5],[1,2,3,4,5],i,j,flag,other))throw Error(source);count++;}
 process.stdout.write(String(count));`],{encoding:'utf8',timeout:10000,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}});
 expect(output).toBe('540');
});
test('review overlapping concrete branch writes retain the prior 128-position capacity',()=>{
 const yes=Array.from({length:80},(_,i)=>`a[${i}]=99;`).join('');
 const no=Array.from({length:80},(_,i)=>`a[${i}]=-99;`).join('');
 prove(`if(flag){${yes}}else{${no}}const proof=flag?a[0]===99 && a[79]===99:a[0]===-99 && a[79]===-99;`,{...inputs(),a:array(80,81)});
});
test('review unsupported numeric replacement keeps preceding symbolic write',()=>{
 const values=inputs();const [completion,context]=run('a[i]=99;a[j]=(a[0]=77,"unsupported");',values);
 expect(hasExecutionBoundary(completion)).toBe(true);expect(readSymbolicIndex(values.a,0,context)).toMatchObject({value:77});
});
test('review NaN infinity and signed-zero replacement numbers retain their semantics',()=>{
 prove('a[i]=NaN;const nan=a[i]!==a[i];a[i]=Infinity;const inf=a[i]===Infinity;a[i]=-0;const proof=nan && inf && 1/a[i]===-Infinity;');
});
test('review graph retains ordered guarded records and old slice snapshot identities',()=>{
 const values=inputs();const [completion,after]=run('const old=a.slice();if(flag)a[i]=99;a[j]=-99;',values);
 expect(completion).toBe(Undefined);
 const current=getSymbolicArrayShape(values.a,after)!,old=getSymbolicArrayShape(after.value.scope.old,after)!;
 const graph=encodeGraph({state:after,a:values.a,current,old,i:values.i,j:values.j,flag:values.flag});
 const node=(ref:any):any=>graph.nodes.find(entry=>entry.id===ref.ref);
 const field=(ref:any,name:string):any=>node(ref).entries.find((entry:any)=>entry[0]===name)[1];
 const now=field(graph.roots.current,'sequence'),before=field(graph.roots.old,'sequence');
 expect(now).not.toEqual(before);expect(field(now,'base')).toEqual(before);
 const stores=node(field(now,'stores'));expect(stores.kind).toBe('array');expect(stores.length).toBe(2);
 const first=stores.entries.find((e:any)=>e[0]==='0')[1],last=stores.entries.find((e:any)=>e[0]==='1')[1];
 expect(field(first,'index')).toEqual(graph.roots.i);expect(field(last,'index')).toEqual(graph.roots.j);
 expect(field(first,'offset')).toBe(0);expect(field(last,'offset')).toBe(0);
 expect(field(field(first,'value'),'value')).toBe(99);expect(field(field(last,'value'),'value')).toBe(-99);
 expect(field(first,'guard')).toEqual(graph.roots.flag);expect(field(field(last,'guard'),'value')).toBe(true);
 const heap=node(field(graph.roots.state,'heap')),entry=heap.entries.find((e:any)=>e[0].ref===(graph.roots.a as any).ref);
 expect(field(entry[1],'symbolicArray')).toEqual(graph.roots.current);
});
test('review finite fractional keys are not silently rounded to array indices',()=>{
 const values={...inputs(),i:number(0,3,false)};
 const [completion,after]=run('let reached=0;a[i]=(reached=1,99);',values);
 expect(hasExecutionBoundary(completion)).toBe(true);expect(after.value.scope.reached).toMatchObject({value:1});
 expect(getSymbolicArrayShape(values.a,after)!.sequence).toBe(getSymbolicArrayShape(values.a,nodeInitialExecutionContext)!.sequence);
});
test('review prior symbolic key read is resolved under each later guard context without cache leakage',()=>{
 prove('const old=a[j];if(flag)a[i]=99;const first=flag?(i===j?a[j]===99:a[j]===old):a[j]===old;const proof=first && (!flag?a[j]===old:true);');
});
test('review repeated unconditional symbolic overwrite does not consume history capacity',()=>{
 const writes=Array.from({length:140},(_,n)=>`a[i]=${n};`).join('');
 prove(writes+'const proof=a[i]===139;');
});
test('review symbolic store record capacity retains prior writes and last RHS effect',()=>{
 const values={...inputs(),a:array(132,133)};
 const writes=Array.from({length:128},(_,n)=>`a[i+${n}]=${n};`).join('');
 const [completion,after]=run(writes+'let reached=0;a[i+128]=(reached=1,999);',values);
 expect(hasExecutionBoundary(completion)).toBe(true);expect(after.value.scope.reached).toMatchObject({value:1});
 expect(readSymbolicIndex(values.a,values.i,after)).toMatchObject({value:0});
});
test('review a conditional captured receiver updates only its selected array',()=>{
 prove('let selected=flag?a:b;selected[i]=(selected=a,99);const proof=flag?a[i]===99 && b[i]<=10:b[i]===99 && a[i]<=10;');
});
test('review a branching RHS preserves original key and merges its resulting writes',()=>{
 prove('const captured=i;a[i]=flag?(i=j,99):(i=0,-99);const proof=flag?a[captured]===99:a[captured]===-99;');
});
test('review symbolic index store never invokes an unsupported receiver hook',()=>{
 const values=inputs();let calls=0;values.a.propertyAccess={read(){return undefined;},write(){calls++;return undefined;}};
 const [completion,after]=run('let reached=0;a[i]=(reached=1,99);',values);
 expect(hasExecutionBoundary(completion)).toBe(true);expect(calls).toBe(0);expect(after.value.scope.reached).toMatchObject({value:1});
 expect(after.value.heap && after.value.heap.get(values.a)).toBeUndefined();
});
test('review distinct symbolic inputs without optional ids must never alias',()=>{
 const values=inputs();delete values.i.id;delete values.j.id;
 const [completion,after]=run('a[i]=99;const unknown=a[j]===99;',values);
 expect(completion).toBe(Undefined);expect((after.value.scope.unknown as ReturnType<typeof ESBoolean>).value).toBeUndefined();
});

// Fresh resume review: these probes extend the inherited pre-pause holdouts.
function notChain(value:TESBoolean,count:number):TESBoolean {
 for(let n=0;n<count;n++)value={...ESBoolean(),expression:{kind:'not',operand:value}};
 return value;
}
function storeBranches() {
 const values=inputs(),base=setVariablesInScope(nodeInitialExecutionContext,values);
 const [yes,afterYes]=evaluateCode('a[i]=99;',base),[no,afterNo]=evaluateCode('a[j]=-99;',base);
 expect(yes).toBe(Undefined);expect(no).toBe(Undefined);
 return {values,base,afterYes,afterNo,left:getSymbolicArrayShape(values.a,afterYes)!,right:getSymbolicArrayShape(values.a,afterNo)!};
}
test('review guard height accounts for a shared subtree reached again on a deeper path',()=>{
 const {left,right}=storeBranches();
 const shared=notChain(ESBoolean(),8),deep=notChain(shared,9);
 const guard:TESBoolean={...ESBoolean(),expression:{kind:'select',condition:shared,consequent:deep,alternate:ESBoolean(false)}};
 expect(()=>mergeSymbolicArrayStores(guard,left,right,[])).toThrow(SymbolicArrayStoreJoinError);
});
test('review cyclic guard expressions stop before solving or publishing a joined snapshot',()=>{
 const {left,right}=storeBranches(),guard=ESBoolean();guard.expression={kind:'not',operand:guard};
 expect(()=>mergeSymbolicArrayStores(guard,left,right,[])).toThrow(SymbolicArrayStoreJoinError);
});
test('review broad guard expression graphs decline within their node budget',()=>{
 const {left,right}=storeBranches();
 function tree(depth:number):TESBoolean {return depth?{...ESBoolean(),expression:{kind:'select',condition:ESBoolean(),consequent:tree(depth-1),alternate:tree(depth-1)}}:ESBoolean();}
 expect(()=>mergeSymbolicArrayStores(tree(8),left,right,[])).toThrow(SymbolicArrayStoreJoinError);
});
test('review guard-budget branch joins retain both already-written snapshots',()=>{
 const {values,base,afterYes,afterNo}=storeBranches(),guard=notChain(ESBoolean(),18);
 const [completion]=mergeBranchResults(guard,base,[Undefined,afterYes],[Undefined,afterNo]);
 expect(isForkedCompletion(completion)).toBe(true);if(!isForkedCompletion(completion))throw Error('Expected retained fork');
 for(const [leaf] of [completion.consequent,completion.alternate])expect(isExecutionBoundary(leaf)).toBe(true);
 expect(readSymbolicIndex(values.a,values.i,completion.consequent[1])).toMatchObject({value:99});
 expect(readSymbolicIndex(values.a,values.j,completion.alternate[1])).toMatchObject({value:-99});
});
for(const kind of ['deep','cycle'])test('review '+kind+' index expression stops after RHS and before changing storage',()=>{
 const values=inputs(),index=number(0,3,true);
 if(kind==='cycle')index.expression={kind:'binary',operator:'+',left:index,right:ESNumber(0)};
 else {let nested=number(0,3,true);for(let depth=0;depth<10;depth++)nested={...ESNumber(),expression:{kind:'unary',operator:'+',operand:nested}};index.expression={kind:'unary',operator:'+',operand:nested};}
 const [completion,after]=run('a[0]=77;let reached=0;a[k]=(reached=1,99);',{...values,k:index});
 expect(hasExecutionBoundary(completion)).toBe(true);expect(after.value.scope.reached).toMatchObject({value:1});
 expect(readSymbolicIndex(values.a,0,after)).toMatchObject({value:77});
});
test('review numeric negative zero keys overwrite index zero without losing replacement sign',()=>{
 prove('a[i]=-0;const proof=1/a[0]===-Infinity && a.length>=4;', {...inputs(),i:ESNumber(-0)});
});
for(const index of [NaN,Infinity,-Infinity,4294967295])test('review unsupported numeric key '+String(index)+' preserves RHS effects',()=>{
 const [completion,after]=run('let reached=0;a[i]=(reached=1,99);',{...inputs(),i:ESNumber(index)});
 expect(hasExecutionBoundary(completion)).toBe(true);expect(after.value.scope.reached).toMatchObject({value:1});
});
test('review context-proved equivalent overwrite never erases the sibling branch history',()=>{
 prove('a[i]=7;if(i===j)a[j]=9;const proof=i===j?a[i]===9:a[i]===7;');
});
