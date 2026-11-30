import {evaluateCode,nodeInitialExecutionContext,hasExecutionBoundary,isForkedCompletion} from '../src';
import {setVariablesInScope} from '../src/execution-context/ExecutionContext';
import {Any,ESNumber,Undefined} from '../src/types';
import {ESBoolean} from '../src/boolean/ESBoolean';
import {ESString} from '../src/string/String';
import {ESObject} from '../src/Object';
import {ESFunction} from '../src/Function/Function';
import {createRegExpLiteral,isRegExp} from '../src/regexp/RegExp';
import {matchSymbol,toPrimitiveSymbol} from '../src/Object/wellKnownSymbols';
import {markUnsupportedBoundaryObject} from '../src/execution-context/analysis-failure';
import {assertPinnedNode,compareModule} from './commonjs/oracle';

beforeAll(assertPinnedNode);
function run(source:string,inputs:{[name:string]:Any}={}){return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,inputs));}
function normal(source:string,inputs:{[name:string]:Any}={}){const [done,context]=run(source,inputs);expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);return context;}
for(const source of [
 `const r=/a/i;r.lastIndex=7;const made=new RegExp(r);module.exports=RegExp(r)===r&&made!==r&&made.lastIndex===0&&made.test('A')&&r.lastIndex===7;`,
 `const r=/a/i;r.constructor=null;const made=RegExp(r);module.exports=made!==r&&made.test('A')&&made.lastIndex===0;`,
 `const r=/a/i;const made=RegExp(r,'');module.exports=made!==r&&!made.test('A')&&made.test('a');`,
 `module.exports=new RegExp().test('x')&&RegExp(undefined).test('x')&&RegExp(null).test('null')&&RegExp('').lastIndex===0;`,
 `let trace='';const p={toString:function(){trace=trace+'p';return {};},valueOf:function(){trace=trace+'v';return 'a';}};const f={toString:function(){trace=trace+'f';return 'i';}};const r=new RegExp(p,f,(trace=trace+'e'));module.exports=trace==='epvf'&&r.test('A');`,
 `let trace='',caught='';try{new RegExp({toString:function(){trace='p';throw 'pattern';}},{toString:function(){trace='wrong';return 'i';}});}catch(e){caught=e;}finally{trace=trace+'f';}module.exports=caught==='pattern'&&trace==='pf';`,
 `let trace='',caught='';try{new RegExp({toString:function(){trace='p';return 'a';}},{toString:function(){trace=trace+'f';throw 'flags';}});}catch(e){caught=e;}module.exports=caught==='flags'&&trace==='pf';`,
 `const r=/a/;module.exports=r.constructor===RegExp&&RegExp.prototype.constructor===RegExp&&r instanceof RegExp;`
])test('RegExp construction matches pinned Node: '+source,()=>{expect(compareModule(source).loaded).toMatchObject({value:true});});
test('brand remains distinct from false match classification during cloning',()=>{
 const r=createRegExpLiteral('a','i');Object.assign(r,{wellKnownSymbols:new Map([[matchSymbol,ESBoolean(false)]])});
 const context=normal(`const made=RegExp(r);const proof=made!==r&&made.test('A');`,{r});expect(context.value.scope.proof).toMatchObject({value:true});
});
test('regexp-like objects read source before flags and explicit flags skip its property',()=>{
 const trace:string[]=[];const value=ESObject();Object.assign(value,{wellKnownSymbols:new Map([[matchSymbol,ESBoolean(true)]]),propertyAccess:{read(name:string,context:any){trace.push(name);return name==='source'?[ESString('a'),context]:name==='flags'?[ESString('i'),context]:undefined;},write(){return undefined;}}});
 const context=normal(`const first=new RegExp(value);const second=new RegExp(value,'');const proof=first.test('A')&&!second.test('A');`,{value});expect(context.value.scope.proof).toMatchObject({value:true});expect(trace).toEqual(['source','flags','source']);
});
test('prototype allocation lookup precedes both conversions without a fabricated receiver',()=>{
 const trace:string[]=[];const constructor=nodeInitialExecutionContext.value.global.properties.RegExp as any;
 expect(constructor).toBeDefined();const prototype=ESObject();
 const target=Object.assign(ESFunction(function*(){throw Error('ordinary implementation must not run');}),{construct:constructor.construct,propertyAccess:{read(name:string,context:any){if(name==='prototype'){trace.push('prototype');return [prototype,context];}return undefined;},write(){return undefined;}}});
 const pattern=ESObject({toString:ESFunction(function*(_s,_a,c){trace.push('pattern');return [ESString('a'),c] as [Any,typeof c];})});
 const flags=ESObject({toString:ESFunction(function*(_s,_a,c){trace.push('flags');return [ESString('i'),c] as [Any,typeof c];})});
 const context=normal('const made=new target(pattern,flags);',{target,pattern,flags});expect(isRegExp(context.value.scope.made)).toBe(true);expect((context.value.scope.made as any).prototype).toBe(prototype);expect(trace).toEqual(['prototype','pattern','flags']);
});
test('conditional success and syntax throw retain state and must-remain-unknown outcome',()=>{
 const context=normal(`let trace='',answer=false;try{const r=new RegExp(flag?'a':'[','i');trace='created';answer=r.test('A');}catch(e){trace=e.name;}finally{trace=trace+'!';}const proof=flag?(answer&&trace==='created!'):(!answer&&trace==='SyntaxError!');const uncertain=answer;`,{flag:ESBoolean()});expect(context.value.scope.proof).toMatchObject({value:true});expect(context.value.scope.uncertain).toMatchObject({value:undefined});
});
test('open pattern retains successful sibling and prior flags conversion before boundary',()=>{
 const [done]=run(`let trace='',finished=false;const flags={toString:function(){trace='flags';return 'i';}};try{new RegExp(flag?open:'a',flags);}finally{finished=true;}`,{flag:ESBoolean(),open:ESString()});expect(isForkedCompletion(done)).toBe(true);if(!isForkedCompletion(done))throw Error('expected fork');expect(done.consequent[0]).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});expect(done.consequent[1].value.scope.trace).toMatchObject({value:'flags'});expect(done.consequent[1].value.scope.finished).toMatchObject({value:false});expect(done.alternate[0]).toBe(Undefined);expect(done.alternate[1].value.scope.finished).toMatchObject({value:true});
});
test('actual own match override and known own absence preserve inherited match classification',()=>{
 const parent=Object.assign(ESObject(),{wellKnownSymbols:new Map([[matchSymbol,ESBoolean(true)]])});
 const value=markUnsupportedBoundaryObject(Object.assign(ESObject({source:ESString('a'),flags:ESString('i')}),{prototype:parent,modeledPrototype:true,unknownProperties:'fixture',knownAbsentOwnSymbols:[matchSymbol]}));
 const context=normal(`const r=new RegExp(value);let caught=false;try{'a'.startsWith(value);}catch(e){caught=e instanceof TypeError;}const proof=r.test('A')&&caught;`,{value});expect(context.value.scope.proof).toMatchObject({value:true});
});
for(const source of ['RegExp.prototype.test=function(){};','RegExp.prototype.exec=function(){};','RegExp.prototype={};','RegExp.prototype.toString=function(){};'])test('newly reachable intrinsic mutation remains explicit boundary: '+source,()=>{
 const [done]=run(source);expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});
});
test('unmodeled custom primitive conversion retains classified boundary',()=>{
 const value=Object.assign(ESObject(),{wellKnownSymbols:new Map([[toPrimitiveSymbol,ESNumber(1)]])});const [done]=run('new RegExp(value);',{value});expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});
});

for(const method of ['startsWith','includes'])test('shared IsRegExp preserves partial and conditional prototype boundaries for '+method,()=>{
 const value=createRegExpLiteral('a','');value.prototype=Object.assign(ESObject(),{unknownProperties:'unknown match prototype'});
 const [done]=run(`let caught=false;try{'a'.${method}(value);}catch(e){caught=true;}`,{value});expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});
});
test('two successful converted pattern alternatives keep distinct immutable regexp state',()=>{
 const context=normal(`const r=new RegExp({toString:function(){return flag?'a':'b';}});const proof=flag?r.test('a')&&!r.test('b'):r.test('b')&&!r.test('a');`,{flag:ESBoolean()});expect(context.value.scope.proof).toMatchObject({value:true});
});
test('two successful converted flag alternatives retain case sensitivity independently',()=>{
 const context=normal(`const r=new RegExp('a',{toString:function(){return flag?'i':'';}});const result=r.test('A');const proof=flag?result:!result;`,{flag:ESBoolean()});expect(context.value.scope.proof).toMatchObject({value:true});
});
test('regexp-like selected undefined fields use empty defaults, unlike toString returning undefined',()=>{
 const value=Object.assign(ESObject(),{wellKnownSymbols:new Map([[matchSymbol,ESBoolean(true)]])});
 const context=normal(`value.source=flag?undefined:'a';value.flags=flag?undefined:'i';const r=new RegExp(value);const proof=flag?r.test('other'):r.test('A');const ordinary=new RegExp({toString:function(){return undefined;}});const ordinaryProof=ordinary.test('undefined')&&!ordinary.test('');`,{value,flag:ESBoolean()});expect(context.value.scope.proof).toMatchObject({value:true});expect(context.value.scope.ordinaryProof).toMatchObject({value:true});
});
test('unclassified newTarget prototype remains a boundary beside known primitive fallback',()=>{
 const constructor=nodeInitialExecutionContext.value.global.properties.RegExp as any;
 const make=(prototype:Any)=>Object.assign(ESFunction(function*(){throw Error('ordinary call');}),{construct:constructor.construct,properties:{prototype}});
 const [done]=run('new target("a");',{target:make({})});expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});
 const context=normal('const made=new target("a");const proof=made.test("a");',{target:make(ESNumber())});expect(context.value.scope.proof).toMatchObject({value:true});
});
test('explicitly unknown array prototype is not traversed as a complete symbol chain',()=>{
 const [initialized,context]=run('const array=[];');expect(initialized).toBe(Undefined);const array=context.value.scope.array as any;array.modeledPrototype=false;
 const value=createRegExpLiteral('a','');value.prototype=array;const [done]=run('new RegExp(value);',{value});expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});
});
