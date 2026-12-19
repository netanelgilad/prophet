import {execFileSync} from 'child_process';
import {tuple} from '@deaven/tuple';
import {withValue} from '../src/conversion/toString';
import {resolveBoolean} from '../src/symbolic';
import {ESFunction} from '../src/Function/Function';
import {evaluateCode,nodeInitialExecutionContext,hasExecutionBoundary,isForkedCompletion} from '../src';
import {Any,ESNull,Undefined,WithProperties,ThrownValue,FunctionBinding} from '../src/types';
import {ESString} from '../src/string/String';
import {ESBoolean} from '../src/boolean/ESBoolean';
import {ESObject} from '../src/Object';
import {setVariablesInScope,TExecutionContext} from '../src/execution-context/ExecutionContext';
import {getProperties,writeProperty} from '../src/execution-context/Heap';
import {createRegExpLiteral,isRegExp} from '../src/regexp/RegExp';
import {matchSymbol,readWellKnownSymbol,toPrimitiveSymbol} from '../src/Object/wellKnownSymbols';
import {markUnsupportedBoundaryObject} from '../src/execution-context/analysis-failure';
import {assertPinnedNode} from './commonjs/oracle';
beforeAll(assertPinnedNode);
function run(source:string,inputs:{[name:string]:Any}={}){return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,inputs));}
function native(source:string,input:any=null):any{return JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,['-e',source],{input:JSON.stringify(input),encoding:'utf8',timeout:15000,maxBuffer:8*1024*1024,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}}));}
function normal(source:string,inputs:{[name:string]:Any}={}){const [done,context]=run(source,inputs);expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);return context;}
function appended(box:WithProperties,context:TExecutionContext,letter:string):TExecutionContext {const previous=getProperties(box,context).trace as ReturnType<typeof ESString>;return writeProperty(box,'trace',ESString(previous.value+letter),context);}
const grammar:Array<[string,string]>=[
 ['',''],['a','dgimsuy'],['a','v'],['(?i:a)',''],['(?im-s:a.b)',''],['(?<=a)b',''],['(?<!a)b',''],['(a)\\1',''],
 ['\\8',''],['\\8','u'],['\\q',''],['\\q','u'],['[a-\\d]',''],['[a-\\d]','u'],['a{1',''],['a{1','u'],
 ['(?<α>a)\\k<α>','u'],['(?<\\u0061>a)\\k<a>','u'],['(?<𐐀>a)','u'],['\\p{Script=Greek}','u'],['\\p{sc=Grek}','u'],
 ['\\p{White_Space}','u'],['\\p{white_space}','u'],['[\\p{RGI_Emoji}]','v'],['[[a-z]&&[def]]','v'],['[[a-z]--[aeiou]]','v'],
 ['[\\q{ab|cd}]','v'],['[[]',''],['[[]','v'],['a','uv'],['a','ii'],['a','z'],['(',''],['[z-a]',''],['*a',''],['\\u{110000}','u']
];
let grammarOracle:Array<{kind:string;name?:string}>;
beforeAll(()=>{grammarOracle=native(`const rows=JSON.parse(require('fs').readFileSync(0,'utf8'));process.stdout.write(JSON.stringify(rows.map(([pattern,flags])=>{try{new RegExp(pattern,flags);return {kind:'normal'};}catch(error){return {kind:'throw',name:error.name};}})));`,grammar);});
for(let index=0;index<grammar.length;index++)test('review pinned grammar matrix '+index+' '+JSON.stringify(grammar[index]),()=>{
 const [pattern,flags]=grammar[index];const context=normal(`let value,caught='';try{value=new RegExp(pattern,flags);}catch(error){caught=error.name;}`,{pattern:ESString(pattern),flags:ESString(flags)});
 if(grammarOracle[index].kind==='throw')expect(context.value.scope.caught).toMatchObject({value:'SyntaxError'});
 else{expect(context.value.scope.caught).toMatchObject({value:''});const value=context.value.scope.value;expect(isRegExp(value)).toBe(true);expect((value as any).regexpData).toEqual({originalSource:pattern,originalFlags:flags});expect(getProperties(value as WithProperties,context).lastIndex).toMatchObject({value:0});}
});
for(const source of ["RegExp()","new RegExp(undefined)","RegExp('',undefined)","new RegExp(null)"] )test('review default primitive constructor '+source,()=>{
 const expected=native(`const value=${source};process.stdout.write(JSON.stringify({source:value.source,flags:value.flags,lastIndex:value.lastIndex}));`);
 const context=normal(`const value=${source};`);const value=context.value.scope.value as any;expect(isRegExp(value)).toBe(true);expect(value.regexpData).toEqual({originalSource:source.includes('null')?'null':'',originalFlags:''});expect(getProperties(value,context).lastIndex).toMatchObject({value:expected.lastIndex});
});
test('review ordinary call identity and fresh clones preserve originals and reset lastIndex',()=>{
 const source=`const original=/a/i;original.lastIndex=17;const same=RegExp(original);const clone=new RegExp(original);const changed=RegExp(original,'');const proof=same===original&&clone!==original&&changed!==original&&original.lastIndex===17&&clone.lastIndex===0&&changed.lastIndex===0&&clone.test('A')&&!changed.test('A');`;
 expect(native(source+`process.stdout.write(JSON.stringify(proof));`)).toBe(true);expect(normal(source).value.scope.proof).toMatchObject({value:true});
});
test('review branded match false bypasses call identity but still copies private source and flags',()=>{
 expect(native(`const r=/a/i;r[Symbol.match]=false;r.lastIndex=7;const copy=RegExp(r);process.stdout.write(JSON.stringify({different:copy!==r,source:copy.source,flags:copy.flags,lastIndex:copy.lastIndex,original:r.lastIndex}));`)).toEqual({different:true,source:'a',flags:'i',lastIndex:0,original:7});
 const input=createRegExpLiteral('a','i');input.wellKnownSymbols=new Map([[matchSymbol,ESBoolean(false)]]);
 input.propertyAccess={read(name,context){if(name==='source'||name==='flags'||name==='constructor')return [ThrownValue(ESString('must not read '+name)),context];return undefined;},write(){return undefined;}};
 const context=normal(`input.lastIndex=7;const result=RegExp(input);const proof=result!==input&&result.lastIndex===0&&input.lastIndex===7;`,{input});
 expect(context.value.scope.proof).toMatchObject({value:true});expect((context.value.scope.result as any).regexpData).toEqual({originalSource:'a',originalFlags:'i'});
});
test('review conditional match fact distinguishes call identity without losing branded copy semantics',()=>{
 const flag=ESBoolean(),input=createRegExpLiteral('a','i');input.wellKnownSymbols=new Map([[matchSymbol,flag]]);
 const context=normal(`const result=RegExp(input);const proof=flag?result===input:result!==input;const unknown=result===input;`,{input,flag});
 expect(context.value.scope.proof).toMatchObject({value:true});expect(context.value.scope.unknown).toMatchObject({value:undefined});
});
test('review regexp-like call shortcut can return an unbranded object while new reads source and flags',()=>{
 expect(native(`const like={[Symbol.match]:true,constructor:RegExp,source:'a',flags:'i'};const same=RegExp(like),copy=new RegExp(like);process.stdout.write(JSON.stringify(same===like&&copy!==like&&copy.test('A')));`)).toBe(true);
 const like=ESObject({source:ESString('a'),flags:ESString('i')});like.wellKnownSymbols=new Map([[matchSymbol,ESBoolean(true)]]);
 const context=normal(`like.constructor=RegExp;const same=RegExp(like),copy=new RegExp(like);const proof=same===like&&copy!==like&&copy.test('A');`,{like});expect(context.value.scope.proof).toMatchObject({value:true});
});
test('review brand bypasses source/flags access while constructor getter only affects call shortcut',()=>{
 const input=createRegExpLiteral('a','i'),box=ESObject({trace:ESString('')});
 input.propertyAccess={read(name,context){if(name==='constructor')return [ThrownValue(ESString('constructor')),appended(box,context,'c')];if(name==='source'||name==='flags')return [ThrownValue(ESString('wrong')),context];return undefined;},write(){return undefined;}};
 const context=normal(`let caught='';try{RegExp(input);}catch(error){caught=error;}const copy=new RegExp(input);const proof=caught==='constructor'&&box.trace==='c'&&copy!==input&&copy.lastIndex===0;`,{input,box});expect(context.value.scope.proof).toMatchObject({value:true});
});
test('review flags conversion completes before invalid flags win over unknown or oversized pattern',()=>{
 for(const input of [ESString(),ESString('a'.repeat(513))]){
 const context=normal(`let trace='',caught='',message='';try{new RegExp({toString(){trace=trace+'p';return input;}},{toString(){trace=trace+'f';return 'uu';}});}catch(error){caught=error.name;message=error.message;}const proof=trace==='pf'&&caught==='SyntaxError';const unknown=message==='Invalid flags supplied to RegExp constructor';`,{input});expect(context.value.scope.proof).toMatchObject({value:true});expect(context.value.scope.unknown).toMatchObject({value:undefined});
 }
});
test('review flags conversion throw takes priority over unknown pattern and retains reached effects',()=>{
 const context=normal(`let trace='',caught='';try{new RegExp({toString(){trace=trace+'p';return input;}},{toString(){trace=trace+'f';throw 'flags';}});}catch(error){caught=error;}const proof=trace==='pf'&&caught==='flags';`,{input:ESString()});expect(context.value.scope.proof).toMatchObject({value:true});
});
test('review constructor ignores extra values after expression evaluation',()=>{
 const source=`let trace='';function extra(){trace=trace+'e';return {toString(){throw 'ignored';}};}const r=new RegExp({toString(){trace=trace+'p';return 'a';}},{toString(){trace=trace+'f';return 'i';}},extra());const proof=trace==='epf'&&r.test('A');`;
 expect(native(source+`process.stdout.write(JSON.stringify(proof));`)).toBe(true);expect(normal(source).value.scope.proof).toMatchObject({value:true});
});
test('review valid unsupported matcher syntax constructs before matching reaches its own boundary',()=>{
 const [done,context]=run(`let constructed=false;const value=new RegExp('(?<=a)b');constructed=true;value.test('ab');`);
 expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});expect(context.value.scope.constructed).toMatchObject({value:true});expect(isRegExp(context.value.scope.value)).toBe(true);
});
for(const [pattern,expectedKind] of [['a'.repeat(513),'budget'],['(?:'.repeat(33)+'a'+')'.repeat(33),'budget'],['(a)'.repeat(33),'budget'],['\\('.repeat(33),'budget'],['['.repeat(33)+']','budget'],['[[](?<n>a)|(?<n>b)','unsupported'],['[[](?<n>a)(?<n>b)','unsupported'],['(?<n>a)(?<m>b)','unsupported'],['(?<\\u006e>a)|(?<n>b)','unsupported'],['\\(?<a>\\(?<b>','unsupported']] )test('review conservative grammar admission '+JSON.stringify(pattern),()=>{
 const [done,context]=run(`let trace='',caught=false,finished=false;try{new RegExp({toString(){trace=trace+'p';return pattern;}},{toString(){trace=trace+'f';return '';}});}catch(error){caught=true;}finally{finished=true;}`,{pattern:ESString(pattern)});
 expect(done).toMatchObject({type:'ExecutionBoundary',kind:expectedKind});expect(context.value.scope.trace).toMatchObject({value:'pf'});expect(context.value.scope.caught).toMatchObject({value:false});expect(context.value.scope.finished).toMatchObject({value:false});
});
for(const pattern of ['a'.repeat(512),'(?:'.repeat(32)+'a'+')'.repeat(32),'(a)'.repeat(32),'\\('.repeat(32),'['.repeat(32)+']'])test('review inclusive source and raw-opening admission '+pattern.length,()=>{
 expect(native(`const pattern=JSON.parse(require('fs').readFileSync(0,'utf8'));new RegExp(pattern);process.stdout.write('true');`,pattern)).toBe(true);
 const context=normal(`const value=new RegExp(pattern);`,{pattern:ESString(pattern)});expect(isRegExp(context.value.scope.value)).toBe(true);
});
test('review symbolic normal SyntaxError and unsupported siblings retain path effects',()=>{
 const [done]=run(`let trace='',caught='',finished=false;try{const value=new RegExp({toString(){trace='converted';return stopped?input:(invalid?'(':'a');}});trace='normal';}catch(error){caught=error.name;}finally{finished=true;}`,{input:ESString(),stopped:ESBoolean(),invalid:ESBoolean()});
 expect(isForkedCompletion(done)).toBe(true);if(!isForkedCompletion(done))throw Error('Expected fork');expect(done.consequent[0]).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});expect(done.consequent[1].value.scope.trace).toMatchObject({value:'converted'});expect(done.consequent[1].value.scope.finished).toMatchObject({value:false});expect(hasExecutionBoundary(done.alternate[0])).toBe(false);expect(done.alternate[0]===Undefined).toBe(true);expect(done.alternate[1].value.scope.finished).toMatchObject({value:true});
});
test('review native class/name adversaries document valid syntax versus conservative admission',()=>{
 const cases=[['[[](?<n>a)|(?<n>b)',''],['[[](?<n>a)(?<n>b)',''],['(?<n>a)(?<m>b)',''],['(?<\\u006e>a)|(?<n>b)',''],['\\(?<a>\\(?<b>',''],['['.repeat(33)+'a'+']'.repeat(33),'v'],['[\\q{ab|cd}]','v']];
 expect(native(`const rows=JSON.parse(require('fs').readFileSync(0,'utf8'));process.stdout.write(JSON.stringify(rows.map(([p,f])=>{try{new RegExp(p,f);return 'normal';}catch(e){return e.name;}})));`,cases)).toEqual(['normal','SyntaxError','normal','normal','normal','normal','normal']);
});
for(const explicit of [false,true])for(const prototypeThrows of [false,true])test('review source flags prototype and conversion order '+explicit+' '+prototypeThrows,()=>{
 const source=`let trace='';const p={toString(){trace+='P';return 'a';}},f={toString(){trace+='F';return 'i';}};const like={[Symbol.match]:true,get source(){trace+='s';return p;},get flags(){trace+='f';return f;}};const target=new Proxy(RegExp,{get(t,key){if(key==='prototype'){trace+='p';${prototypeThrows?"throw 'prototype';":"return t.prototype;"}}return Reflect.get(t,key);}});let caught='';try{Reflect.construct(RegExp,${explicit?"[like,'i']":"[like]"},target);}catch(e){caught=e;}process.stdout.write(JSON.stringify({trace,caught}));`;
 const expected={trace:explicit?(prototypeThrows?'sp':'spP'):(prototypeThrows?'sfp':'sfpPF'),caught:prototypeThrows?'prototype':''};expect(native(source)).toEqual(expected);
 const box=ESObject({trace:ESString('')});const p=ESObject({toString:ESFunction(function*(_self,_args,context){return tuple(ESString('a'),appended(box,context,'P'));})});
 const f=ESObject({toString:ESFunction(function*(_self,_args,context){return tuple(ESString('i'),appended(box,context,'F'));})});
 const like=ESObject({});like.wellKnownSymbols=new Map([[matchSymbol,ESBoolean(true)]]);
 like.propertyAccess={read(name,context){if(name==='source')return [p,appended(box,context,'s')];if(name==='flags')return [f,appended(box,context,'f')];return undefined;},write(){return undefined;}};
 const original=normal('const value=RegExp;').value.scope.value as FunctionBinding;
 const target=Object.assign({},original,{propertyAccess:{read(name:string,context:TExecutionContext):[Any,TExecutionContext]|undefined{if(name==='prototype')return [prototypeThrows?ThrownValue(ESString('prototype')):original.properties.prototype,appended(box,context,'p')];return undefined;},write(){return undefined;}}});
 const context=normal(`let caught='';try{new target(like${explicit?",'i'":''});}catch(e){caught=e;}`,{target,like,box});
 expect(getProperties(box,context).trace).toMatchObject({value:expected.trace});expect(context.value.scope.caught).toMatchObject({value:expected.caught});
});
test('review actual intrinsic match capability returns a capture array',()=>{
 expect(native(`process.stdout.write(JSON.stringify(typeof RegExp.prototype[Symbol.match]));`)).toBe('function');
 const context=normal(`const value=new RegExp('a');`),value=context.value.scope.value;
 const [hook,after]=readWellKnownSymbol(value,matchSymbol,context);expect((hook as FunctionBinding).function).toBeDefined();
 const [completion, next]=evaluateCode(`const result=hook.call(value,'a'); const proof=result[0]==='a'&&result.index===0;`,setVariablesInScope(after,{hook}));expect(completion).toBe(Undefined);expect(next.value.scope.proof).toMatchObject({value:true});
});
for(const method of ['startsWith','includes'])test('review '+method+' observes own match override and current partial prototype before brand fallback',()=>{
 const input=createRegExpLiteral('a','');input.wellKnownSymbols=new Map<object,Any>([[matchSymbol,ESBoolean(false)],[toPrimitiveSymbol,Undefined]]);
 Object.assign(input.properties,{toString:ESFunction(function*(_self,_args,context){return tuple(ESString('a'),context);})});
 const context=normal(`const answer='abc'.${method}(input);`,{input});expect(context.value.scope.answer).toMatchObject({value:true});
 const other=createRegExpLiteral('a','');other.prototype=markUnsupportedBoundaryObject(Object.assign(ESObject({}),{unknownProperties:'review replacement RegExp prototype',modeledPrototype:true}));
 const [completion]=run(`'abc'.${method}(input);`,{input:other});expect(completion).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});
});
test('review same-name foreign symbol cannot override actual intrinsic match identity',()=>{
 const input=createRegExpLiteral('a','');input.wellKnownSymbols=new Map([[{name:'Symbol.match'},ESBoolean(false)]]);
 const context=normal(`const same=RegExp(input);let caught='';try{'abc'.startsWith(input);}catch(e){caught=e.name;}const proof=same===input&&caught==='TypeError';`,{input});expect(context.value.scope.proof).toMatchObject({value:true});
});
test('review partial own match facts cannot invent absence or bypass unknown prototypes',()=>{
 const partial=markUnsupportedBoundaryObject(Object.assign(ESObject({}),{unknownProperties:'review input'}));
 const [done,context]=run(`let trace='before';new RegExp(input);trace='after';`,{input:partial});expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});expect(context.value.scope.trace).toMatchObject({value:'before'});
 const explicit=Object.assign(partial,{wellKnownSymbols:new Map([[matchSymbol,Undefined]])});
 const [completion]=run(`new RegExp(input);`,{input:explicit});expect(completion).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});
});
test('review shared symbol lookup rejects cycles and deep chains before recursive host failure',()=>{
 const first=ESObject({}),second=ESObject({});first.prototype=second;second.prototype=first;
 const [cycle]=run(`new RegExp(input);`,{input:first});expect(cycle).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});
 let deep:Any=ESNull;for(let index=0;index<300;index++)deep=Object.assign(ESObject({}),{prototype:deep});
 const [depth]=run(`new RegExp(input);`,{input:deep});expect(depth).toMatchObject({type:'ExecutionBoundary',kind:'budget'});
});
for(const flags of ['','u','v'])test('review native huge quantifier divergence remains unsupported '+flags,()=>{
 const pattern='a{2147483648,2147483647}';expect(native(`const pair=JSON.parse(require('fs').readFileSync(0,'utf8'));new RegExp(pair[0],pair[1]);process.stdout.write('true');`,[pattern,flags])).toBe(true);
 const [done,context]=run(`let trace='',caught=false;try{new RegExp({toString(){trace=trace+'p';return pattern;}},{toString(){trace=trace+'f';return flags;}});}catch(error){caught=true;}`,{pattern:ESString(pattern),flags:ESString(flags)});
 expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});expect(context.value.scope.trace).toMatchObject({value:'pf'});expect(context.value.scope.caught).toMatchObject({value:false});
 const invalid=normal(`let caught='';try{new RegExp(pattern,'uu');}catch(error){caught=error.name;}const proof=caught==='SyntaxError';`,{pattern:ESString(pattern)});expect(invalid.value.scope.proof).toMatchObject({value:true});
});
test('review independent successful conversion forks keep immutable source flags identities and snapshots',()=>{
 const chooseSource=ESBoolean(),chooseFlags=ESBoolean();
 const before=normal(`const first=new RegExp({toString(){return chooseSource?'a':'b';}},{toString(){return chooseFlags?'i':'';}});const alias=first;const proof=chooseSource?(chooseFlags?first.test('A'):!first.test('A')):!first.test('A');`,{chooseSource,chooseFlags});
 expect(before.value.scope.proof).toMatchObject({value:true});
 const seen:Any[]=[];
 withValue(before.value.scope.first,before,(value,branch)=>{const source=resolveBoolean(chooseSource,branch.value.knowledge),flags=resolveBoolean(chooseFlags,branch.value.knowledge);expect(typeof source).toBe('boolean');expect(typeof flags).toBe('boolean');expect((value as any).regexpData).toEqual({originalSource:source?'a':'b',originalFlags:flags?'i':''});expect(getProperties(value as WithProperties,branch).lastIndex).toMatchObject({value:0});seen.push(value);return [Undefined,branch];});
 expect(seen).toHaveLength(4);expect(new Set(seen).size).toBe(4);
 const [done,after]=evaluateCode(`alias.lastIndex=chooseSource?3:9;const second=new RegExp(chooseSource?'c':'d','i');const proof2=chooseSource?first.lastIndex===3:first.lastIndex===9;`,before);expect(hasExecutionBoundary(done)).toBe(false);expect(done===Undefined).toBe(true);expect(after.value.scope.proof2).toMatchObject({value:true});
 withValue(before.value.scope.first,before,(value,branch)=>{expect(getProperties(value as WithProperties,branch).lastIndex).toMatchObject({value:0});expect((value as any).regexpData.originalSource).toBe(resolveBoolean(chooseSource,branch.value.knowledge)?'a':'b');return [Undefined,branch];});
});
for(const field of ['source','flags'])test('review regexp-like undefined '+field+' choices apply defaults after branch selection',()=>{
 const like=ESObject({source:ESString('a'),flags:ESString('')});like.wellKnownSymbols=new Map([[matchSymbol,ESBoolean(true)]]);
 const source=field==='source'?`like.source=flag?undefined:'a';const value=new RegExp(like);const proof=flag?value.test('z'):!value.test('z');`:`like.flags=flag?undefined:'i';const value=new RegExp(like);const proof=flag?!value.test('A'):value.test('A');`;
 const context=normal(source,{like,flag:ESBoolean()});expect(context.value.scope.proof).toMatchObject({value:true});
});
test('review object conversion returning undefined is text rather than the raw undefined default',()=>{
 const source=`const value=new RegExp({toString(){return undefined;}});let caught='';try{new RegExp('a',{toString(){return undefined;}});}catch(error){caught=error.name;}const proof=value.test('undefined')&&caught==='SyntaxError';`;
 expect(native(source+`process.stdout.write(JSON.stringify(proof));`)).toBe(true);const context=normal(source);expect(context.value.scope.proof).toMatchObject({value:true});expect((context.value.scope.value as any).regexpData.originalSource).toBe('undefined');
});
test('review raw decimal ceiling accepts exact edge and arbitrary leading zeros while retaining native syntax errors',()=>{
 const cases:Array<[string,string]>=[['a{2147483647}','normal'],['a{2147483647,2147483646}','SyntaxError'],['0'.repeat(500)+'1','normal'],['a{00000000000000000001}','normal']];
 for(const [pattern,expected] of cases){expect(native(`const p=JSON.parse(require('fs').readFileSync(0,'utf8'));let result='normal';try{new RegExp(p);}catch(error){result=error.name;}process.stdout.write(JSON.stringify(result));`,pattern)).toBe(expected);const context=normal(`let result='normal';try{new RegExp(pattern);}catch(error){result=error.name;}`,{pattern:ESString(pattern)});expect(context.value.scope.result).toMatchObject({value:expected});}
 for(const pattern of ['2147483648','a{00000000002147483648}']){const [done]=run('new RegExp(pattern);',{pattern:ESString(pattern)});expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});}
});
test('review validator is never invoked beyond admission and unrelated parser failures are not guest SyntaxError',()=>{
 const library=require('@eslint-community/regexpp');const spy=jest.spyOn(library.RegExpValidator.prototype,'validatePattern');
 try{
  for(const [pattern,flags] of [['a'.repeat(513),''],['(a)'.repeat(33),''],['[[](?<n>a)|(?<n>b)',''],['a{2147483648,2147483647}',''],['(', 'uu']]){
   const [done]=run(`new RegExp(pattern,flags);`,{pattern:ESString(pattern),flags:ESString(flags)});expect(hasExecutionBoundary(done)||(done as any).type==='ThrownValue').toBe(true);
  }
  expect(spy).not.toHaveBeenCalled();
  normal(`const value=new RegExp('a');`);expect(spy).toHaveBeenCalledTimes(1);
  spy.mockImplementation(()=>{throw new Error('review unexpected parser failure');});
  expect(()=>run(`let caught='';try{new RegExp('a');}catch(error){caught=error.name;}`)).toThrow('review unexpected parser failure');
 }finally{spy.mockRestore();}
});
test('review v nested-set and legacy class-text false positives remain explicit budgets or unsupported results',()=>{
 const accepted='['.repeat(32)+'a'+']'.repeat(32);expect(native(`const p=JSON.parse(require('fs').readFileSync(0,'utf8'));new RegExp(p,'v');process.stdout.write('true');`,accepted)).toBe(true);expect(isRegExp(normal(`const value=new RegExp(pattern,'v');`,{pattern:ESString(accepted)}).value.scope.value)).toBe(true);
 const [deep]=run(`new RegExp(pattern,'v');`,{pattern:ESString('['.repeat(33)+'a'+']'.repeat(33))});expect(deep).toMatchObject({type:'ExecutionBoundary',kind:'budget'});
 const classText='[(?<n>)(?<m>)]';expect(native(`new RegExp(${JSON.stringify(classText)});process.stdout.write('true');`)).toBe(true);const [named]=run(`new RegExp(pattern);`,{pattern:ESString(classText)});expect(named).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});
});
test('review current prototype constructor affects identity while global binding replacement does not change captured intrinsic',()=>{
 const source=`const C=RegExp;const original=/a/i;original.lastIndex=8;RegExp=function Other(){};const same=C(original);C.prototype.constructor=function Replacement(){};const copy=C(original);const proof=same===original&&copy!==original&&copy.lastIndex===0&&original.lastIndex===8&&copy.test('A');`;
 expect(native(source+`process.stdout.write(JSON.stringify(proof));`)).toBe(true);expect(normal(source).value.scope.proof).toMatchObject({value:true});
});
for(const operation of ["RegExp.prototype.test=function(){return false;};","RegExp.prototype.exec=function(){return null;};","RegExp.prototype={};","RegExp.prototype.source='changed';"])test('review newly reachable intrinsic mutations retain explicit boundaries '+operation,()=>{
 const [done,context]=run(`let trace='before',caught=false;try{${operation}trace='after';}catch(error){caught=true;}`);
 expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});expect(context.value.scope.trace).toMatchObject({value:'before'});expect(context.value.scope.caught).toMatchObject({value:false});
});
test('review known primitive newTarget prototypes fall back but unclassified metadata remains a boundary',()=>{
 const constructor=normal('const value=RegExp;').value.scope.value as FunctionBinding;
 for(const prototype of [Undefined,ESNull,ESBoolean(false),ESString('not an object')]){
  const target=Object.assign({},constructor,{properties:{...constructor.properties,prototype}});
  const context=normal(`const value=new target('a');const proof=value.test('a');`,{target});expect(context.value.scope.proof).toMatchObject({value:true});expect((context.value.scope.value as WithProperties).prototype).toBe(constructor.properties.prototype);
 }
 const target=Object.assign({},constructor,{properties:{...constructor.properties,prototype:{}}});
 const [done,context]=run(`let trace='',caught=false;try{new target({toString(){trace='wrong conversion';return 'a';}});}catch(error){caught=true;}`,{target});
 expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});expect(context.value.scope.trace).toMatchObject({value:''});expect(context.value.scope.caught).toMatchObject({value:false});
});
