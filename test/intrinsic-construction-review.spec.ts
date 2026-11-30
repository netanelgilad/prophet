import {execFileSync} from 'child_process';
import {tuple} from '@deaven/tuple';
import {ESTree} from 'cherow';
import {evaluateCode,nodeInitialExecutionContext,hasExecutionBoundary,isForkedCompletion} from '../src';
import {Any,FunctionBinding,ESNumber,ESNull,Undefined,ThrownValue,ReturnValue,BreakValue,ContinueValue} from '../src/types';
import {ESString} from '../src/string/String';
import {ESBoolean} from '../src/boolean/ESBoolean';
import {ESObject} from '../src/Object';
import {ESFunction} from '../src/Function/Function';
import {setVariablesInScope,setCurrentThisValue,TExecutionContext} from '../src/execution-context/ExecutionContext';
import {BranchResult,evaluateBranches} from '../src/execution-context/branches';
import {bindNormal,evaluateStatements} from '../src/evaluate';
import {parseECMACompliant} from '../src/parseECMACompliant';
import {invoke} from '../src/ASTResolvers';
import {getProperties} from '../src/execution-context/Heap';
import {hasInstanceSymbol,toPrimitiveSymbol} from '../src/Object/wellKnownSymbols';
import {UnsupportedAnalysisError,ExecutionBudgetError,withAnalysisFailureContext,markUnsupportedBoundaryObject} from '../src/execution-context/analysis-failure';
import {createConsoleModel} from '../src/node/console';
import {resolveBoolean,selectValue} from '../src/symbolic';
import {assertPinnedNode} from './commonjs/oracle';
beforeAll(assertPinnedNode);
type Hook=(args:Any[],context:TExecutionContext,newTarget:FunctionBinding)=>BranchResult;
function intrinsic(hook:Hook):FunctionBinding&{construct:Hook} {
 return Object.assign(ESFunction(function*(_self,args,context){return tuple(args[0]||Undefined,context);}),{construct:hook});
}
function run(source:string,inputs:{[name:string]:Any}={}) {return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,inputs));}
function statements(source:string,context:TExecutionContext):BranchResult{return evaluateStatements(parseECMACompliant(source).body as ESTree.Statement[],context);}
function native(source:string):any{return JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,['-e',source],{encoding:'utf8',timeout:10000,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}}));}
const nonConstructors=['undefined','null','true','false','0','NaN','"text"','({})','[]','String.prototype.toLowerCase'];
for(const expression of nonConstructors)test('review new nonconstructor '+expression+' keeps argument effects and catch/finally',()=>{
 const source=`let trace='',answer='';const object={mark:0};function argument(){trace=trace+'a';object.mark=7;return 1;}try{new (${expression})(argument());trace=trace+'wrong';}catch(error){answer=error.name;}finally{trace=trace+'f';}const proof=trace==='af'&&object.mark===7&&answer==='TypeError';`;
 expect(native(source+`process.stdout.write(JSON.stringify(proof));`)).toBe(true);
 const [done,context]=run(source);expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});
});
test('review argument throw wins over nonconstructor rejection',()=>{
 const source=`let trace='',answer='';function argument(){trace='arg';throw 'argument';}try{new null(argument());}catch(error){answer=error;}finally{trace=trace+'!';}const proof=answer==='argument'&&trace==='arg!';`;
 expect(native(source+`process.stdout.write(JSON.stringify(proof));`)).toBe(true);const [done,context]=run(source);expect(done===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});
});
for(const input of [ESNumber(),ESBoolean(),ESString()])test('review unknown '+input.type+' is never a constructor',()=>{
 const [done,context]=run(`let result='';try{new input();}catch(error){result=error.name;}const proof=result==='TypeError';`,{input});
 expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});
});
test('review conditional ordinary constructor and invalid target preserve caller and argument mutation',()=>{
 const [done,context]=run(`const box={count:0};function Good(value){this.value=value;}function argument(){box.count=box.count+1;return box.count;}const owner={run:function(){let result='';const selected=flag?Good:null;try{const value=new selected(argument());result=value.value;}catch(error){result=error.name;}finally{box.count=box.count+1;}return this===owner&&(flag?result===1:result==='TypeError')&&box.count===2;}};const proof=owner.run();`,{flag:ESBoolean()});
 expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});
});
test('review hook dispatch precedes prototype read and ordinary call remains independent',()=>{
 let calls=0;const result=ESObject({answer:ESNumber(19)});
 const target=intrinsic((args,context,newTarget)=>{calls++;expect(newTarget).toBe(target);expect(args).toHaveLength(1);expect(args[0]).toMatchObject({value:11});expect(context.value.thisValue).toBe(context.value.scope.owner);return [result,context];});
 target.unmodeledPropertyReads=['prototype'];markUnsupportedBoundaryObject(target);
 const [done,context]=run(`const owner={run:function(){const x=new target(11);const y=target(27);return x===expected&&x.answer===19&&y===27&&this===owner;}};const proof=owner.run();`,{target,expected:result});
 expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});expect(calls).toBe(1);
});
test('review hook normal and throw outcomes restore caller this while preserving effects and conditional heap',()=>{
 const console=createConsoleModel();const other=ESObject({});const flag=ESBoolean();const target=intrinsic((_args,context,newTarget)=>{
  expect(newTarget).toBe(target);const caller=context.value.thisValue;expect(caller).toBe(context.value.scope.owner);
  return bindNormal(statements(`box.count=box.count+1;console.log('hook');`,context),(_value,after)=>evaluateBranches(flag,after,
   branch=>{expect(resolveBoolean(flag,branch.value.knowledge)).toBe(true);return [ESObject({value:ESNumber(7)}),setCurrentThisValue(branch,other)];},
   branch=>{expect(resolveBoolean(flag,branch.value.knowledge)).toBe(false);return [ThrownValue(ESString('hook throw')),setCurrentThisValue(branch,other)];}));
 });
 const [done,context]=run(`const box={count:0};const owner={run:function(){console.log('before');let answer='';try{const x=new target();answer=x.value;}catch(e){answer=e;}finally{console.log('finally');}return this===owner&&box.count===1&&(flag?answer===7:answer==='hook throw');}};const proof=owner.run();`,{target,flag,console:console.module});
 expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});
 const paths=console.inspectOutput(context);expect(paths.length).toBeGreaterThan(0);paths.forEach(path=>expect(path.chunks.map(chunk=>chunk.value)).toEqual(['before\n','hook\n','finally\n']));
});
test('review hook callback boundary keeps reached callback environment and this beside normal sibling',()=>{
 const flag=ESBoolean();const callbackSelf=ESObject({tag:ESString('callback')});
 const stop=ESFunction(function*(_self,_args,_context){throw new ExecutionBudgetError('review callback budget');});
 const target=intrinsic((args,context)=>invoke(args[0],[],context,callbackSelf));
 const [done]=run(`let caught=false,finished=false;const box={mark:''};const owner={run:function(){try{const x=new target(function(){const local='callback-local';box.mark=this.tag;if(flag)stop.call(this);return {value:9};});box.mark=x.value;}catch(e){caught=true;}finally{finished=true;}}};owner.run();`,{target,stop,flag});
 expect(isForkedCompletion(done)).toBe(true);if(!isForkedCompletion(done))throw Error('Expected partial fork');
 expect(done.consequent[0]).toMatchObject({type:'ExecutionBoundary',kind:'budget',message:'review callback budget'});
 expect(done.consequent[1].value.scope.local).toMatchObject({value:'callback-local'});
 // Stopped callback activation/local and callback receiver must not be unwound.
 expect(done.consequent[1].value.thisValue).toBe(callbackSelf);
 expect(getProperties(done.consequent[1].value.scope.box as ReturnType<typeof ESObject>,done.consequent[1]).mark).toMatchObject({value:'callback'});
 expect(done.consequent[1].value.scope.caught).toMatchObject({value:false});expect(done.consequent[1].value.scope.finished).toMatchObject({value:false});
 expect(done.alternate[0]===Undefined).toBe(true);expect(done.alternate[1].value.scope.finished).toMatchObject({value:true});expect(done.alternate[1].value.scope.caught).toMatchObject({value:false});
});
for(const kind of ['unsupported','budget'])test('review thrown '+kind+' hook failure retains explicit reached checkpoint',()=>{
 const target=intrinsic((_args,context)=>{const [done,after]=statements(`box.mark='reached';`,context);expect(done===Undefined).toBe(true);
  return withAnalysisFailureContext(after,()=>{throw kind==='budget'?new ExecutionBudgetError('review hook stop'):new UnsupportedAnalysisError('review hook stop');});});
 const [done,context]=run(`const box={mark:'before'};let caught=false,finished=false;try{new target();}catch(e){caught=true;}finally{finished=true;}`,{target});
 expect(done).toMatchObject({type:'ExecutionBoundary',kind,message:'review hook stop'});expect(getProperties(context.value.scope.box as ReturnType<typeof ESObject>,context).mark).toMatchObject({value:'reached'});
 expect(context.value.scope.caught).toMatchObject({value:false});expect(context.value.scope.finished).toMatchObject({value:false});
});
for(const value of [Undefined,ESNull,ESNumber(0),ESString('x'),ESBoolean(false)])test('review primitive hook return '+value.type+' violates embedding contract',()=>{
 const target=intrinsic((_args,context)=>[value,context]);expect(()=>run(`let caught=false;try{new target();}catch(e){caught=true;}`,{target})).toThrow(/construct|object|hook/i);
});
test('review symbolic primitive hook arm cannot borrow ordinary receiver fallback',()=>{
 const flag=ESBoolean(),object=ESObject({});const target=intrinsic((_args,context)=>[selectValue(flag,object,ESNumber(0)),context]);
 expect(()=>run('new target();',{target,flag})).toThrow(/construct|object|hook/i);
});
for(const guard of ['nonConstructible','unmodeledConstruct'])test('review '+guard+' guard precedes hook capability',()=>{
 let called=false;const target=Object.assign(intrinsic((_args,context)=>{called=true;return [ESObject({}),context];}),guard==='nonConstructible'?{nonConstructible:true}:{unmodeledConstruct:'review unsupported construction'});markUnsupportedBoundaryObject(target);
 const [done,context]=run(`let trace='',answer='';function argument(){trace='argument';}try{new target(argument());}catch(e){answer=e.name;}`,{target});
 expect(called).toBe(false);expect(context.value.scope.trace).toMatchObject({value:'argument'});
 if(guard==='nonConstructible'){expect(done===Undefined).toBe(true);expect(context.value.scope.answer).toMatchObject({value:'TypeError'});}else expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported',message:'review unsupported construction'});
});
for(const value of [ReturnValue(ESObject({})),BreakValue(),ContinueValue()])test('review '+value.type+' cannot escape an intrinsic construction contract',()=>{
 const target=intrinsic((_args,context)=>[value,context]);expect(()=>run(`new target();`,{target})).toThrow(/construct|object|hook|completion/i);
});
test('review independent native construct trap confirms argument-first dispatch without prototype access',()=>{
 expect(native(`let trace='';function target(value){trace+='call';return value;}
 const selected=new Proxy(target,{get(target,key){if(key==='prototype')throw 'premature prototype';return Reflect.get(target,key);},construct(target,args,newTarget){trace+='construct';if(newTarget!==selected)throw 'wrong identity';return {value:args[0]};}});
 function argument(){trace+='arg';return 11;}const value=new selected(argument());const called=selected(27);
 process.stdout.write(JSON.stringify({trace,value:value.value,called}));`)).toEqual({trace:'argconstructcall',value:11,called:27});
});
test('review ordinary constructors retain primitive fallback and explicit object array function replacements',()=>{
 const source=`function Primitive(){this.value=1;return 3;}function ObjectResult(){this.value=2;return {value:3};}function ArrayResult(){return [4];}function FunctionResult(){return function(){return 5;};}function Prototype(){this.value=6;}Prototype.prototype={tag:7};const p=new Prototype();const proof=(new Primitive()).value===1&&(new ObjectResult()).value===3&&(new ArrayResult())[0]===4&&(new FunctionResult())()===5&&p.value===6&&p.tag===7;`;
 expect(native(source+`process.stdout.write(JSON.stringify(proof));`)).toBe(true);const [done,context]=run(source);expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});
});
test('review conditional intrinsic targets receive selected identity and branch knowledge',()=>{
 const flag=ESBoolean(),leftValue=ESObject({value:ESNumber(1)}),rightValue=ESObject({value:ESNumber(2)});
 const left=intrinsic((_args,context,target)=>{expect(target).toBe(left);expect(resolveBoolean(flag,context.value.knowledge)).toBe(true);return [leftValue,context];});
 const right=intrinsic((_args,context,target)=>{expect(target).toBe(right);expect(resolveBoolean(flag,context.value.knowledge)).toBe(false);return [rightValue,context];});
 const [done,context]=run(`const selected=flag?left:right;const result=new selected();const proof=flag?(result===leftValue&&result.value===1):(result===rightValue&&result.value===2);`,{flag,left,right,leftValue,rightValue});
 expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});
});
test('review argument mutation cannot replace the previously evaluated hook target',()=>{
 const first=intrinsic((args,context,target)=>{expect(target).toBe(first);expect(args[0]).toMatchObject({value:13});return [ESObject({value:ESNumber(1)}),context];});
 const second=intrinsic((_args,context)=>[ESObject({value:ESNumber(2)}),context]);
 const [done,context]=run(`const holder={ctor:first};function argument(){holder.ctor=second;return 13;}const value=new holder.ctor(argument());const proof=value.value===1&&holder.ctor===second;`,{first,second});
 expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});
});
test('review symbolic normal hook object results retain identities without receiver substitution',()=>{
 const flag=ESBoolean(),yes=ESObject({value:ESNumber(3)}),no=ESObject({value:ESNumber(4)});const target=intrinsic((_args,context)=>[selectValue(flag,yes,no),context]);
 const [done,context]=run(`const value=new target();const proof=flag?(value===yes&&value.value===3):(value===no&&value.value===4);`,{flag,target,yes,no});
 expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});
});
test('review construction TypeError class is known while expression-dependent diagnostics remain unknown',()=>{
 // Root found the former fabricated common message conflicts with native source-dependent diagnostics.
 expect(native(`const messages=[];for(const source of ['new null()','const value=0;new value()'])try{eval(source);}catch(error){messages.push({name:error.name,message:error.message});}process.stdout.write(JSON.stringify(messages));`)).toEqual([
  {name:'TypeError',message:'null is not a constructor'},{name:'TypeError',message:'value is not a constructor'}]);
 for(const expression of ['null','String.prototype.toLowerCase']){
  const [done,context]=run(`let kind='',message='';try{new (${expression})();}catch(error){kind=error.name;message=error.message;}const proof=kind==='TypeError';const diagnostic=message==='Value is not a constructor';`);
  expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});expect(context.value.scope.diagnostic).toMatchObject({value:undefined});
 }
});
test('review array and function hook results preserve supplied reference identity',()=>{
 const target=intrinsic((args,context)=>[args[0],context]);
 const [done,context]=run(`const array=[1],fn=function(){return 2;};const a=new target(array),b=new target(fn);const proof=a===array&&a[0]===1&&b===fn&&b()===2;`,{target});
 expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});
});
test('review ordinary prototype lookup observes argument mutation while target identity stays captured',()=>{
 const source=`function Original(value){this.value=value;this.kind='original';}function Other(){this.kind='other';}Original.prototype={tag:'before'};let selected=Original;function argument(){selected=Other;Original.prototype={tag:'after'};return 13;}const result=new selected(argument());const proof=selected===Other&&result.kind==='original'&&result.value===13&&result.tag==='after';`;
 expect(native(source+`process.stdout.write(JSON.stringify(proof));`)).toBe(true);const [done,context]=run(source);expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});
});
test('review Math keeps ordinary object identity and supported methods without inventing descriptor or API completeness',()=>{
 expect(native(`process.stdout.write(JSON.stringify({kind:typeof Math,same:Math.valueOf()===Math,keys:Object.keys(Math),tag:Object.prototype.toString.call(Math),ceil:typeof Math.ceil}));`)).toEqual({kind:'object',same:true,keys:[],tag:'[object Math]',ceil:'function'});
 const [done,context]=run(`let kind='';try{new Math();}catch(error){kind=error.name;}const proof=typeof Math==='object'&&Math.valueOf()===Math&&kind==='TypeError'&&Math.floor(1.8)===1;`);
 expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});
 for(const source of ['Object.keys(Math);','Math.ceil(1.2);']){const [completion]=run(source);expect(completion).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});}
 for(const source of ['Object.prototype.toString.call(Math);','Math.toString();']){const [completion]=run(source);expect(completion).toMatchObject({type:'ExecutionBoundary',kind:'unsupported',message:'Unmodeled host Symbol.toStringTag read: Math API'});}
});
function partialSymbolObject(absent:ReadonlyArray<object>,prototype:Any=ESNull,modeledPrototype=true){return markUnsupportedBoundaryObject(Object.assign(ESObject({},'unmodeled'),{unknownProperties:'review partial object',knownAbsentOwnSymbols:absent,prototype,modeledPrototype}));}
test('review declared own symbol absence traverses inherited hook with actual receiver and operand effects',()=>{
 expect(native(`let trace='',target;const operand={};const proto={[Symbol.hasInstance](value){trace+='h';return this===target&&value===operand;}};target=Object.create(proto);function left(){trace+='l';return operand;}function right(){trace+='r';return target;}const answer=left() instanceof right();process.stdout.write(JSON.stringify({answer,trace}));`)).toEqual({answer:true,trace:'lrh'});
 const operand=ESObject({}),proto=ESObject({});let hookCalls=0;
 const target=partialSymbolObject([hasInstanceSymbol],proto);
 const hook=ESFunction(function*(self,args,context){hookCalls++;expect(self).toBe(target);expect(context.value.thisValue).toBe(target);expect(args[0]).toBe(operand);
  return bindNormal(statements(`box.trace=box.trace+'h';`,context),(_value,after)=>[ESBoolean(true),after]);});
 proto.wellKnownSymbols=new Map([[hasInstanceSymbol,hook]]);
 const [done,context]=run(`const box={trace:''};function left(){box.trace=box.trace+'l';return operand;}function right(){box.trace=box.trace+'r';return target;}const owner={run:function(){const result=left() instanceof right();return this===owner&&result&&box.trace==='lrh';}};const proof=owner.run();`,{target,operand});
 expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});expect(hookCalls).toBe(1);
});
for(const slot of ['callable','undefined'])test('review explicit own symbol slot wins over declared absence '+slot,()=>{
 let inheritedCalls=0,ownCalls=0;
 const inherited=ESFunction(function*(_self,_args,context){inheritedCalls++;return tuple(ESBoolean(false),context);});
 const own=ESFunction(function*(_self,_args,context){ownCalls++;return tuple(ESBoolean(true),context);});
 const proto=ESObject({});proto.wellKnownSymbols=new Map([[hasInstanceSymbol,inherited]]);
 const target=partialSymbolObject([hasInstanceSymbol],proto,false);target.wellKnownSymbols=new Map([[hasInstanceSymbol,slot==='callable'?own:Undefined]]);
 const [done,context]=run(`let result=false,caught='';try{result=({}) instanceof target;}catch(e){caught=e.name;}const proof=${slot==='callable'?"result&&caught===''":"!result&&caught==='TypeError'"};`,{target});
 expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});expect(inheritedCalls).toBe(0);expect(ownCalls).toBe(slot==='callable'?1:0);
});
test('review symbol absence uses identity and cannot authorize another symbol or unknown prototype',()=>{
 const sameName=partialSymbolObject([{name:'Symbol.hasInstance'}]);
 const declared=partialSymbolObject([hasInstanceSymbol]);
 const unknownPrototype=partialSymbolObject([hasInstanceSymbol],ESObject({}),false);
 const parent=partialSymbolObject([],ESNull,true),unknownInheritedSlot=partialSymbolObject([hasInstanceSymbol],parent,true);
 const cases:Array<[Any,string,string]>=[
  [sameName,'({}) instanceof target;','Unmodeled host Symbol.hasInstance read: review partial object'],
  [declared,'String.prototype.toLowerCase.call(target);','Unmodeled host Symbol.toPrimitive read: review partial object'],
  [unknownPrototype,'({}) instanceof target;','Unmodeled host prototype: review partial object'],
  [unknownInheritedSlot,'({}) instanceof target;','Unmodeled host Symbol.hasInstance read: review partial object']
 ];
 for(const [target,source,message] of cases){const [completion,context]=run(`let trace='before';${source}trace='after';`,{target});expect(completion).toMatchObject({type:'ExecutionBoundary',kind:'unsupported',message});expect(context.value.scope.trace).toMatchObject({value:'before'});}
 expect(toPrimitiveSymbol).not.toBe(hasInstanceSymbol);
});
test('review complete inherited symbol absence permits actual noncallable TypeError for Math',()=>{
 expect(native(`let caught='';try{1 instanceof Math;}catch(e){caught=e.name;}process.stdout.write(JSON.stringify(caught));`)).toBe('TypeError');
 const [done,context]=run(`let caught='';try{1 instanceof Math;}catch(e){caught=e.name;}const proof=caught==='TypeError';`);
 expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});
});
