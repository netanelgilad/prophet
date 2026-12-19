import {execFileSync} from 'child_process';
import {evaluateCode,nodeInitialExecutionContext,hasExecutionBoundary,isForkedCompletion} from '../src';
import {setVariablesInScope,setCurrentThisValue} from '../src/execution-context/ExecutionContext';
import {Any,ESNull,ESNumber,Undefined,ThrownValue} from '../src/types';
import {ESBoolean} from '../src/boolean/ESBoolean';
import {ESString} from '../src/string/String';
import {ESObject} from '../src/Object';
import {hasInstanceSymbol,matchSymbol,readWellKnownSymbol} from '../src/Object/wellKnownSymbols';
import {ESFunction} from '../src/Function/Function';
import {BranchResult,evaluateBranches} from '../src/execution-context/branches';
import {ExecutionBudgetError,markUnsupportedBoundaryObject,withAnalysisFailureContext} from '../src/execution-context/analysis-failure';
import {getProperties,writeProperty} from '../src/execution-context/Heap';
import {tuple} from '@deaven/tuple';
import {encodeGraph} from '../src/cli/graph';
import {compareModule,assertPinnedNode} from './commonjs/oracle';
import {loadTest262,runTest262Variant,test262Root,variantsFor} from './test262/runner';
import {readdirSync} from 'fs';
import {join} from 'path';
beforeAll(assertPinnedNode);
function run(source:string,inputs:{[name:string]:Any}={}){return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,inputs));}
for(const source of ['undefined','null','true','false','1','NaN','"value"','({})','[]','Math','(()=>0)'])
 test('new on known nonconstructor gives guest TypeError after arguments: '+source,()=>{
  const code=`let trace='';let name='';try {const value=${source};new value((trace=trace+'a'));}catch(error){name=error.name;}finally{trace=trace+'f';}module.exports=name==='TypeError'&&trace==='af';`;
  expect(compareModule(code).loaded).toMatchObject({value:true});
 });
for(const value of [ESNumber(),ESBoolean(),ESString()])test('unknown primitive content is still known nonconstructible: '+value.type,()=>{
 const [done,context]=run(`let caught='';try{new value();}catch(e){caught=e.name;}const proof=caught==='TypeError';`,{value});
 expect(hasExecutionBoundary(done)).toBe(false);expect(done).toBe(Undefined);expect(context.value.scope.proof).toMatchObject({value:true});
});
test('argument throw takes precedence over nonconstructor TypeError',()=>{
 expect(compareModule(`let trace='';function argument(){trace='argument';throw 'argument-error';}let caught='';try{new null(argument());}catch(e){caught=e;}module.exports=trace==='argument'&&caught==='argument-error';`).loaded).toMatchObject({value:true});
});
test('conditional constructor and nonconstructor keep allocation and catch/finally state correlated',()=>{
 const [done,context]=run(`let effects=0,caught=false;function Constructor(x){this.x=x;}const selected=flag?Constructor:7;let result;try{result=new selected((effects=effects+1));}catch(e){caught=e.name==='TypeError';}finally{effects=effects+10;}const proof=effects===11&&(flag?(!caught&&result.x===1):caught);`,{flag:ESBoolean()});
 expect(hasExecutionBoundary(done)).toBe(false);expect(done).toBe(Undefined);expect(context.value.scope.proof).toMatchObject({value:true});
});
test('intrinsic construction precedes prototype access and is distinct from all ordinary call receivers',()=>{
 let calls=0,constructions=0;const object=ESObject({marker:ESString('constructed')});
 const intrinsic=markUnsupportedBoundaryObject(Object.assign(ESFunction(function*(_self,_args,context){calls++;return tuple(ESString('called'),context);}),{
  unmodeledPropertyReads:['prototype'],
  construct:(args:Any[],context:any,newTarget:Any):BranchResult=>{constructions++;expect(newTarget).toBe(intrinsic);expect(args[0]).toMatchObject({value:3});return [object,context];}
 }));
 const [done,context]=run(`const made=new Intrinsic(3);const called=Intrinsic();const borrowed=Intrinsic.call({});const proof=made===expected&&called==='called'&&borrowed==='called';`,{Intrinsic:intrinsic,expected:object});
 expect(hasExecutionBoundary(done)).toBe(false);expect(done).toBe(Undefined);expect(context.value.scope.proof).toMatchObject({value:true});expect(calls).toBe(2);expect(constructions).toBe(1);
 const graph=encodeGraph({value:intrinsic});
 const root=graph.nodes.find(node=>node.id===(graph.roots.value as {ref:string}).ref)!;
 const entry=(root.entries as Array<[string,{ref:string}]>).find(pair=>pair[0]==='construct')!;
 expect(entry).toBeDefined();expect(graph.nodes.find(node=>node.id===entry[1].ref)).toMatchObject({kind:'opaque-function'});
});
test('construction hook sees current caller this and argument heap effects',()=>{
 const holder=ESObject({count:ESNumber(0)}),receiver=ESObject({label:ESString('caller')});let before:any;
 const intrinsic=Object.assign(ESFunction(function*(){throw Error('ordinary call must not run');}),{
  construct:(args:Any[],context:any,newTarget:Any):BranchResult=>{
   before=context;expect(newTarget).toBe(intrinsic);expect(context.value.thisValue).toBe(receiver);
   expect(getProperties(holder,context).count).toMatchObject({value:1});expect(args[0]).toMatchObject({value:1});
   return [ESObject({ok:ESBoolean(true)}),setCurrentThisValue(writeProperty(holder,'count',ESNumber(2),context),ESObject())];
  }
 });
 const [done,context]=run(`function work(){const made=new Intrinsic((holder.count=holder.count+1));return made.ok&&this===receiver&&holder.count===2;}const proof=work.call(receiver);`,{Intrinsic:intrinsic,holder,receiver});
 expect(hasExecutionBoundary(done)).toBe(false);expect(done).toBe(Undefined);expect(context.value.scope.proof).toMatchObject({value:true});expect(before).toBeDefined();
});
test('symbolic constructor identity selects the matching hook',()=>{
 const make=(label:string)=>{const intrinsic=Object.assign(ESFunction(function*(){throw Error('call');}),{
  construct:(_args:Any[],context:any,newTarget:Any):BranchResult=>{expect(newTarget).toBe(intrinsic);return [ESObject({label:ESString(label)}),context];}});return intrinsic;};
 const [done,context]=run(`const selected=flag?A:B;const value=new selected();const proof=flag?value.label==='A':value.label==='B';`,{A:make('A'),B:make('B'),flag:ESBoolean()});
 expect(hasExecutionBoundary(done)).toBe(false);expect(done).toBe(Undefined);expect(context.value.scope.proof).toMatchObject({value:true});
});
test('hook object/guest-throw branches preserve heap and finally',()=>{
 const flag=ESBoolean(),box=ESObject({mark:ESNumber(0)});
 const intrinsic=Object.assign(ESFunction(function*(){throw Error('call');}),{
  construct:(_args:Any[],context:any):BranchResult=>evaluateBranches(flag,context,
   yes=>[ThrownValue(ESString('rejected')),writeProperty(box,'mark',ESNumber(1),yes)],
   no=>[ESObject({ok:ESBoolean(true)}),writeProperty(box,'mark',ESNumber(2),no)])});
 const [done,context]=run(`let result='';try{result=(new Intrinsic()).ok?'ok':'bad';}catch(e){result=e;}finally{box.mark=box.mark+10;}const proof=flag?(result==='rejected'&&box.mark===11):(result==='ok'&&box.mark===12);`,{Intrinsic:intrinsic,flag,box});
 expect(hasExecutionBoundary(done)).toBe(false);expect(done).toBe(Undefined);expect(context.value.scope.proof).toMatchObject({value:true});
});
test('hook budget leaf retains reached heap and completed sibling',()=>{
 const flag=ESBoolean(),box=ESObject({mark:ESNumber(0)});
 const intrinsic=Object.assign(ESFunction(function*(){throw Error('call');}),{
  construct:(_args:Any[],context:any):BranchResult=>evaluateBranches(flag,context,
   yes=>{const reached=writeProperty(box,'mark',ESNumber(7),yes);return withAnalysisFailureContext(reached,()=>{throw new ExecutionBudgetError('fixture construction budget');});},
   no=>[ESObject(),writeProperty(box,'mark',ESNumber(8),no)])});
 const [done]=run(`let caught=false,finished=false;try{new Intrinsic();}catch(e){caught=true;}finally{box.mark=box.mark+10;}finished=true;`,{Intrinsic:intrinsic,box});
 expect(isForkedCompletion(done)).toBe(true);if(!isForkedCompletion(done))throw Error('Expected branches');
 expect(done.consequent[0]).toMatchObject({type:'ExecutionBoundary',kind:'budget'});expect(getProperties(box,done.consequent[1]).mark).toMatchObject({value:7});
 expect(done.consequent[1].value.scope.finished).toMatchObject({value:false});expect(done.consequent[1].value.scope.caught).toMatchObject({value:false});
 expect(done.alternate[0]).toBe(Undefined);expect(getProperties(box,done.alternate[1]).mark).toMatchObject({value:18});expect(done.alternate[1].value.scope.finished).toMatchObject({value:true});
});
for(const marker of ['nonConstructible','unmodeledConstruct'])test('construction marker precedes optional hook: '+marker,()=>{
 let called=0;const intrinsic=markUnsupportedBoundaryObject(Object.assign(ESFunction(function*(){throw Error('call');}),{
  [marker]:marker==='nonConstructible'?true:'fixture construction unsupported',construct:(_a:Any[],c:any):BranchResult=>{called++;return [ESObject(),c];}}));
 const [done,context]=run(`let caught='';try{new Intrinsic();}catch(e){caught=e.name;}`,{Intrinsic:intrinsic});
 expect(called).toBe(0);if(marker==='nonConstructible'){expect(done).toBe(Undefined);expect(context.value.scope.caught).toMatchObject({value:'TypeError'});}else expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});
});
for(const value of [Undefined,ESNull,ESNumber(1),ESString('bad')])test('primitive hook return violates internal contract: '+value.type,()=>{
 const intrinsic=Object.assign(ESFunction(function*(_s,_a,c){return tuple(value,c);}),{construct:(_a:Any[],c:any):BranchResult=>[value,c]});
 expect(()=>run('new Intrinsic();',{Intrinsic:intrinsic})).toThrow(/Intrinsic construct hook must return an object/);
});
test('ordinary constructors retain primitive fallback, reference replacements and prototype choice',()=>{
 expect(compareModule(`const replacement={kind:'object'},array=[],fn=function(){};function Primitive(){this.mark=1;return 9;}Primitive.prototype={tag:2};function Reference(){return replacement;}function ArrayResult(){return array;}function FunctionResult(){return fn;}const p=new Primitive();module.exports=p.mark===1&&p.tag===2&&(new Reference())===replacement&&(new ArrayResult())===array&&(new FunctionResult())===fn;`).loaded).toMatchObject({value:true});
});

test('unclassified embedding value remains an analysis boundary rather than invented nonconstructor knowledge',()=>{
 const [done]=run('new target();',{target:{}});
 expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});
});

for(const target of ['null','(()=>0)'])test('nonconstructor error diagnostics stay unknown beyond name and prototype: '+target,()=>{
 const source=`let name='',message='',instance=false;const target=${target};try{new target();}catch(e){name=e.name;message=e.message;instance=e instanceof TypeError;}const known=name==='TypeError'&&instance;const uncertain=message==='Value is not a constructor';`;
 const expected=JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,['--no-global-search-paths','-e',source+'process.stdout.write(JSON.stringify({known,uncertain}));'],{encoding:'utf8',timeout:10000,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}}));
 expect(expected).toEqual({known:true,uncertain:false});
 const [done,context]=run(source);expect(hasExecutionBoundary(done)).toBe(false);expect(done).toBe(Undefined);
 expect(context.value.scope.known).toMatchObject({value:true});expect(context.value.scope.uncertain).toMatchObject({value:undefined});
});

test('remaining complete new-expression candidates retain explicit shared frontiers',()=>{
 const active=[
  'spread-mult-empty.js','spread-mult-expr.js','spread-mult-literal.js','spread-sngl-empty.js','spread-sngl-expr.js','spread-sngl-literal.js',
  'spread-obj-skip-non-enumerable.js','spread-mult-obj-null.js','spread-mult-obj-undefined.js','spread-obj-mult-spread.js','spread-obj-null.js','spread-obj-overrides-prev-properties.js','spread-obj-undefined.js','spread-err-mult-err-obj-unresolvable.js','spread-err-mult-err-unresolvable.js','spread-err-sngl-err-obj-unresolvable.js','spread-err-sngl-err-unresolvable.js','S11.2.2_A3_T1.js','S11.2.2_A3_T2.js','S11.2.2_A3_T3.js','S11.2.2_A3_T4.js','S11.2.2_A3_T5.js','S11.2.2_A4_T4.js','S11.2.2_A4_T5.js','S11.2.2_A2.js'];
 const files=readdirSync(join(test262Root,'test/language/expressions/new')).filter(name=>name.endsWith('.js')&&!active.includes(name)).sort();
 const results:Array<{file:string;variant:string;error:string}>=[];
 for(const name of files){const file=loadTest262('language/expressions/new/'+name);
  let variants;try{variants=variantsFor(file);}catch(error){results.push({file:name,variant:'metadata',error:String(error)});continue;}
  for(const variant of variants){let error='';try{runTest262Variant(file,variant);}catch(failure){error=String(failure);}results.push({file:name,variant,error});}
 }
 console.log('P056_INACTIVE_NEW',JSON.stringify(results));
 expect(results.filter(result=>!result.error)).toEqual([]);
});

test('Math retains object identity, inherited Object methods and existing floor semantics',()=>{
 expect(compareModule(`const original=Math;const method=Math.floor;const proof=typeof Math==='object'&&Math===original&&Math instanceof Object&&Math.valueOf()===Math&&Math.valueOf===Object.prototype.valueOf&&method===Math.floor&&Math.floor(1.9)===1;module.exports=proof;`).loaded).toMatchObject({value:true});
});
test('Math partial object model keeps unmodeled tag and absent APIs as boundaries',()=>{
 for(const source of ['Math.toString();','Math.ceil(1.1);']){const [done]=run(source);expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});}
});

test('declared absent own symbol traverses the real prototype and preserves inherited receiver',()=>{
 const nativeSource=`const parent={};const target=Object.create(parent);Object.defineProperty(parent,Symbol.hasInstance,{value:function(value){return this===target&&value===7;}});process.stdout.write(JSON.stringify(7 instanceof target));`;
 expect(JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,['-e',nativeSource],{encoding:'utf8',timeout:10000,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}}))).toBe(true);
 let calls=0;const parent=ESObject();const target=markUnsupportedBoundaryObject(Object.assign(ESObject(),{unknownProperties:'partial fixture',modeledPrototype:true,prototype:parent,knownAbsentOwnSymbols:[hasInstanceSymbol]}));
 Object.assign(parent,{wellKnownSymbols:new Map([[hasInstanceSymbol,ESFunction(function*(self,args,context){calls++;expect(self).toBe(target);expect(args[0]).toMatchObject({value:7});return tuple(ESBoolean(true),context);})]])});
 const [done,context]=run('const proof=7 instanceof target;',{target});expect(hasExecutionBoundary(done)).toBe(false);expect(done).toBe(Undefined);expect(context.value.scope.proof).toMatchObject({value:true});expect(calls).toBe(1);
});
test('an explicit own symbol slot wins over an absent-own declaration and inherited slot',()=>{
 const parent=Object.assign(ESObject(),{wellKnownSymbols:new Map([[hasInstanceSymbol,ESFunction(function*(){throw Error('inherited hook must not run');})]])});
 const target=markUnsupportedBoundaryObject(Object.assign(ESObject(),{unknownProperties:'partial fixture',modeledPrototype:true,prototype:parent,knownAbsentOwnSymbols:[hasInstanceSymbol],wellKnownSymbols:new Map([[hasInstanceSymbol,Undefined]])}));
 const [done,context]=run(`let caught=false;try{7 instanceof target;}catch(error){caught=error instanceof TypeError;}const proof=caught;`,{target});expect(hasExecutionBoundary(done)).toBe(false);expect(done).toBe(Undefined);expect(context.value.scope.proof).toMatchObject({value:true});
});
test('own-symbol absence is keyed by identity and cannot certify an unknown prototype or other symbols',()=>{
 for(const metadata of [{},{knownAbsentOwnSymbols:[{name:'Symbol.hasInstance'}]},{knownAbsentOwnSymbols:[hasInstanceSymbol],modeledPrototype:false}]){
  const target=markUnsupportedBoundaryObject(Object.assign(ESObject(),{unknownProperties:'partial fixture',modeledPrototype:true},metadata));
  const [done]=run('1 instanceof target;',{target});expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});
 }
 const target=markUnsupportedBoundaryObject(Object.assign(ESObject(),{unknownProperties:'partial fixture',modeledPrototype:true,knownAbsentOwnSymbols:[hasInstanceSymbol]}));
 expect(()=>readWellKnownSymbol(target,matchSymbol,nodeInitialExecutionContext)).toThrow(/Unmodeled host Symbol.match/);
});
