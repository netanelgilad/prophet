import {execFileSync} from 'child_process';
import {tuple} from '@deaven/tuple';
import {evaluateCode,nodeInitialExecutionContext,hasExecutionBoundary,isForkedCompletion} from '../src';
import {Any,ESNull,ESNumber,TESNumber,Undefined,WithProperties,ThrownValue} from '../src/types';
import {ESString} from '../src/string/String';
import {ESBoolean} from '../src/boolean/ESBoolean';
import {ESObject} from '../src/Object';
import {ESFunction} from '../src/Function/Function';
import {setVariablesInScope,TExecutionContext} from '../src/execution-context/ExecutionContext';
import {getProperties,writeProperty} from '../src/execution-context/Heap';
import {symbolicNumberArray,readSymbolicIndex} from '../src/array/symbolic';
import {toPrimitiveSymbol} from '../src/Object/wellKnownSymbols';
import {markUnsupportedBoundaryObject} from '../src/execution-context/analysis-failure';
import {assertPinnedNode} from './commonjs/oracle';
import {loadTest262,runTest262Variant} from './test262/runner';
import {selectValue} from '../src/symbolic';
beforeAll(assertPinnedNode);
function run(source:string,values:{[name:string]:Any}={}){return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,values));}
function normal(source:string,values:{[name:string]:Any}={}){const [done,context]=run(source,values);expect(hasExecutionBoundary(done)).toBe(false);expect(done).toBe(Undefined);return context;}
function native(source:string):any{return JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,['-e',source],{encoding:'utf8',timeout:10000,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}}));}
function prove(source:string){expect(native(source+';process.stdout.write(JSON.stringify(proof));')).toBe(true);expect(normal(source).value.scope.proof).toMatchObject({value:true});}
function append(box:WithProperties,context:TExecutionContext,text:string){return writeProperty(box,'trace',ESString((getProperties(box,context).trace as ReturnType<typeof ESString>).value+text),context);}
const contracts=[
 `let x=1;const result=(x+=(x=10,2));const proof=x===3&&result===3;`,
 `let calls=0,keyCalls=0;const original={x:4};let receiver=original,key='x';function base(){calls=calls+1;return receiver;}function getKey(){keyCalls=keyCalls+1;return key;}const result=(base()[getKey()]+=(receiver={x:100},key='other',2));const proof=calls===1&&keyCalls===1&&result===6&&original.x===6&&receiver.x===100&&receiver.other===undefined;`,
 `const a=[7,8,9];const alias=a;let i=1;const result=(a[i]+=(i=0,a.length=0,5));const proof=result===13&&alias.length===2&&alias[0]===undefined&&alias[1]===13;`,
 `const old={n:2,valueOf(){return this.n;}};const box={x:old};const result=(box.x+=(old.n=8,box.x=99,3));const proof=result===11&&box.x===11&&old.n===8;`,
 `let trace='';const left={valueOf(){trace=trace+'l';return 'L';}};const right={valueOf(){trace=trace+'r';return 3;}};let x=left;const result=(x+=(trace=trace+'e',right));const proof=result==='L3'&&x==='L3'&&trace==='elr';`,
 `let trace='';const left={valueOf(){trace=trace+'l';right.valueOf=function(){trace=trace+'n';return 'R';};return 2;}};const right={valueOf(){trace=trace+'o';return 7;}};const value=left+right;const proof=value==='2R'&&trace==='ln';`,
 `let trace='';const right={valueOf(){trace=trace+'v';return {};},toString(){trace=trace+'s';return 5;}};const value='X'+right;const proof=value==='X5'&&trace==='vs';`,
 `let trace='';const object={valueOf:17,toString(){trace=trace+'s';return 'x';}};let value=object;value+=2;const proof=value==='x2'&&trace==='s';`,
 `let trace='';const object={valueOf(){trace=trace+'v';return {};},toString(){trace=trace+'s';return {};}};let value=object,caught='';try{value+=2;}catch(error){caught=error.name;}const proof=value===object&&trace==='vs'&&caught==='TypeError';`,
 `let trace='';const object={valueOf(){trace=trace+'l';throw 'conversion';}};const right={valueOf(){trace=trace+'r';return 1;}};let value=object,caught='';try{value+=(trace=trace+'e',right);}catch(error){caught=error;}const proof=value===object&&trace==='el'&&caught==='conversion';`,
 `let trace='';const object={valueOf(){trace=trace+'l';return 3;}};const right={valueOf(){trace=trace+'r';return '4';}};const value=object;let caught='';try{value+=(trace=trace+'e',right);}catch(error){caught=error.name;}const proof=value===object&&trace==='elr'&&caught==='TypeError';`,
 `let trace='',caught='';try{missing+=(trace='rhs',1);}catch(error){caught=error.name;}const proof=trace===''&&caught==='ReferenceError';`,
 `let trace='',caught='';try{value+=(trace='rhs',1);let value=2;}catch(error){caught=error.name;}const proof=trace===''&&caught==='ReferenceError';`,
 `let trace='',value=4,caught='';try{value+=(trace='rhs',(()=>{throw 'right';})());}catch(error){caught=error;}const proof=trace==='rhs'&&caught==='right'&&value===4;`,
 `let trace='';const original={valueOf(){trace=trace+'l';return 5;}};let value=original;const right={valueOf(){trace=trace+'r';value=100;return 2;}};const result=(value+=right);const proof=result===7&&value===7&&trace==='lr';`,
 `let value=1;const result=(value+=2)+(value+=3);const proof=result===9&&value===6;`,
 `const left={valueOf(){return null;}};const right={valueOf(){return true;}};const proof=left+right===1;`,
 `let trace='';const left={valueOf(){trace=trace+'l';return 2;}};const right={valueOf(){trace=trace+'r';return 'x';}};const result=(trace=trace+'a',left)+(trace=trace+'b',right);const proof=result==='2x'&&trace==='ablr';`
];
contracts.forEach((source,index)=>test('review native addition sequencing '+index,()=>prove(source)));
const numericPairs=[['-0','-0'],['-0','0'],['0','-0'],['NaN','2'],['Infinity','-Infinity'],['1e308','1e308'],['undefined','2'],['null','true'],['false','false'],["'x'",'-0'],['2',"'3'"],["'2'",'3'],['0.25','0.5'],['-7','2']];
function encode(value:Any){if((value as any).type==='undefined')return 'undefined';const v=(value as any).value;return typeof v==='number'?(Number.isNaN(v)?'NaN':Object.is(v,-0)?'-0':v===Infinity?'Infinity':v===-Infinity?'-Infinity':v):v;}
numericPairs.forEach(([left,right],index)=>test('review concrete primitive addition and assignment '+index,()=>{
 const source=`let value=${left};const assigned=(value+=${right});const binary=(${left})+(${right});`;
 const expected=native(source+`function encode(v){return typeof v==='number'?(Number.isNaN(v)?'NaN':Object.is(v,-0)?'-0':v===Infinity?'Infinity':v===-Infinity?'-Infinity':v):v;}process.stdout.write(JSON.stringify([encode(value),encode(assigned),encode(binary)]));`);
 const context=normal(source);expect(['value','assigned','binary'].map(name=>encode(context.value.scope[name]))).toEqual(expected);
}));
for(const writeThrows of [false,true])test('review embedding GetValue and PutValue occur once with correct assignment result '+writeThrows,()=>{
 const expected=native(`let trace='',stored=4,result,caught='';const box={get x(){trace+='g';return stored;},set x(value){trace+='s';${writeThrows?"throw 'store';":"stored=value;"}}};try{result=(box.x+=(trace+='r',3));}catch(error){caught=error;}process.stdout.write(JSON.stringify({trace,stored,result:result===undefined?'undefined':result,caught}));`);
 const state=ESObject({trace:ESString(''),stored:ESNumber(4)}),box=ESObject({});
 box.propertyAccess={read(name,context){if(name==='x')return [getProperties(state,context).stored,append(state,context,'g')];return undefined;},write(name,value,context){if(name!=='x')return undefined;const next=append(state,context,'s');return writeThrows?[ThrownValue(ESString('store')),next]:[ESNumber(999),writeProperty(state,'stored',value,next)];}};
 const rhs=ESFunction(function*(_self,_args,context){return tuple(ESNumber(3),append(state,context,'r'));});
 const context=normal(`let result,caught='';try{result=(box.x+=rhs());}catch(error){caught=error;}`,{box,rhs,state});
 expect({trace:encode(getProperties(state,context).trace),stored:encode(getProperties(state,context).stored),result:encode(context.value.scope.result),caught:encode(context.value.scope.caught)}).toEqual(expected);
});
test('review embedding getter throw prevents RHS and write',()=>{
 const state=ESObject({trace:ESString('')}),box=ESObject({});box.propertyAccess={read(name,context){if(name==='x')return [ThrownValue(ESString('read')),append(state,context,'g')];return undefined;},write(){throw Error('write should not run');}};
 const context=normal(`let right=false,caught='';try{box.x+=(right=true,3);}catch(error){caught=error;}const proof=!right&&caught==='read';`,{box});expect(context.value.scope.proof).toMatchObject({value:true});expect(getProperties(state,context).trace).toMatchObject({value:'g'});
});
test('review finite receiver and key choices retain captured reference despite RHS rebinding',()=>{
 const source=`const a={x:1,y:10},b={x:2,y:20};let receiver=flag?a:b,key=other?'x':'y';const result=(receiver[key]+=(receiver={x:99,y:99},key='ignored',3));const proof=flag?(other?a.x===4&&a.y===10&&b.x===2&&b.y===20&&result===4:a.x===1&&a.y===13&&b.x===2&&b.y===20&&result===13):(other?a.x===1&&a.y===10&&b.x===5&&b.y===20&&result===5:a.x===1&&a.y===10&&b.x===2&&b.y===23&&result===23);`;
 for(const flag of [false,true])for(const other of [false,true])expect(native(`const flag=${flag},other=${other};`+source+'process.stdout.write(JSON.stringify(proof));')).toBe(true);
 expect(normal(source,{flag:ESBoolean(),other:ESBoolean()}).value.scope.proof).toMatchObject({value:true});
});
test('review conversion branches preserve throws normal results and unknown outcome',()=>{
 const context=normal(`let trace='',value=1,caught='';const right={valueOf(){trace=trace+'v';if(flag)throw 'chosen';return other?'2':3;}};try{value+=right;}catch(error){caught=error;}const proof=flag?value===1&&caught==='chosen'&&trace==='v':(other?value==='12':value===4)&&caught===''&&trace==='v';const uncertain=value===1;`,{flag:ESBoolean(),other:ESBoolean()});expect(context.value.scope.proof).toMatchObject({value:true});expect(context.value.scope.uncertain).toMatchObject({value:undefined});
});
test('review finite symbolic addition keeps shared solver identity and does not fabricate a concrete value',()=>{
 const context=normal(`let value=input;const result=(value+=2);const proof=value===result&&result>=-8&&result<=12;const reconstructed=result===input+2;const uncertain=value===3;`,{input:bounded(-10,10)});expect(context.value.scope.proof).toMatchObject({value:true});expect(context.value.scope.reconstructed).toMatchObject({value:undefined});expect(context.value.scope.uncertain).toMatchObject({value:undefined});expect(context.value.scope.value).toMatchObject({type:'number',value:undefined});
 // Pure arithmetic has no general structural equality proof for recomputation.
 const before=normal('const a=input+2,b=input+2;const reconstructed=a===b;',{input:bounded(-10,10)});expect(before.value.scope.reconstructed).toMatchObject({value:undefined});
});
test('review unconstrained numeric input retains possible NaN and does not prove self equality',()=>{
 expect(native(`process.stdout.write(JSON.stringify([NaN,1,Infinity].map(input=>{let value=input;value+=2;return value===value;})));`)).toEqual([false,true,true]);
 const context=normal(`let value=input;value+=2;const reflexive=value===value;const equal=value===3;`,{input:ESNumber()});
 expect(context.value.scope.value).toMatchObject({type:'number',value:undefined});expect(context.value.scope.reflexive).toMatchObject({value:undefined});expect(context.value.scope.equal).toMatchObject({value:undefined});
});
function bounded(lo:number,hi:number,integer=false):TESNumber{const n=ESNumber();n.knowledge=[{kind:'finite',subject:n},{kind:'order',left:ESNumber(lo),right:n,strict:false},{kind:'order',left:n,right:ESNumber(hi),strict:false}];if(integer)n.knowledge=n.knowledge.concat({kind:'integer',subject:n});return n;}
test('review symbolic dense store saves original index value and persistent snapshot',()=>{
 const a=symbolicNumberArray({minimumLength:4,maximumLength:5,element:bounded(-10,10)}),i=bounded(0,3,true),j=bounded(0,3,true);
 const initial=setVariablesInScope(nodeInitialExecutionContext,{a,i,j}),before=readSymbolicIndex(a,i,initial);
 const [done,context]=evaluateCode(`const saved=i,old=a[i],snapshot=a.slice(),alias=a;const result=(a[i]+=(i=j,5));const proof=alias[saved]===result&&snapshot[saved]===old&&result>=-5&&result<=15;const reconstructed=result===old+5;`,initial);
 expect(done).toBe(Undefined);expect(context.value.scope.proof).toMatchObject({value:true});expect(context.value.scope.reconstructed).toMatchObject({value:undefined});expect(readSymbolicIndex(a,i,initial)).toBe(before);
 const expression=(context.value.scope.result as TESNumber).expression as any;expect(expression.operator).toBe('+');expect(expression.left).toBe(context.value.scope.old);expect(expression.right).toMatchObject({value:5});
});
test('review unsupported custom primitive leaves preserve the normal sibling and reached state',()=>{
 const blocked=ESObject({valueOf:ESFunction(function*(){throw Error('fallback must not run');})});blocked.wellKnownSymbols=new Map([[toPrimitiveSymbol,ESFunction(function*(){throw Error('hook must not run');})]]);
 const [done]=run(`let trace='',value=1,caught=false,finished=false;try{value+=(trace='rhs',flag?blocked:2);trace='done';}catch(error){caught=true;}finally{finished=true;}`,{flag:ESBoolean(),blocked});
 expect(isForkedCompletion(done)).toBe(true);if(!isForkedCompletion(done))throw Error('Expected fork');expect(done.consequent[0]).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});expect(done.consequent[1].value.scope.trace).toMatchObject({value:'rhs'});expect(done.consequent[1].value.scope.value).toMatchObject({value:1});expect(done.consequent[1].value.scope.caught).toMatchObject({value:false});expect(done.consequent[1].value.scope.finished).toMatchObject({value:false});expect(done.alternate[0]).toBe(Undefined);expect(done.alternate[1].value.scope.value).toMatchObject({value:3});expect(done.alternate[1].value.scope.finished).toMatchObject({value:true});
});
for(const expression of ['[]','function(){}'])test('review exotic addition conversion is a reached boundary '+expression,()=>{
 const [done,context]=run(`let trace='',caught=false,value=1;try{value+=(trace='rhs',${expression});}catch(error){caught=true;}`);expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});expect(context.value.scope.trace).toMatchObject({value:'rhs'});expect(context.value.scope.caught).toMatchObject({value:false});expect(context.value.scope.value).toMatchObject({value:1});
});
test('review partial symbol facts cannot invent absence while actual own nullish hook admits conversion',()=>{
 const input=markUnsupportedBoundaryObject(Object.assign(ESObject({valueOf:ESFunction(function*(_s,_a,context){return tuple(ESNumber(2),context);})}),{unknownProperties:'review partial addition',modeledPrototype:true}));
 const [done]=run('let value=1;value+=input;',{input});expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});
 for(const hook of [Undefined,ESNull]){input.wellKnownSymbols=new Map([[toPrimitiveSymbol,hook]]);const context=normal('let value=1;value+=input;const proof=value===3;',{input});expect(context.value.scope.proof).toMatchObject({value:true});}
});
for(const base of ['null','undefined'])test('review nullish addition reference stops before RHS '+base,()=>{
 expect(native(`let trace='',caught='';try{(${base})[(trace='key','x')]+=(trace='rhs',1);}catch(error){caught=error.name;}process.stdout.write(JSON.stringify({trace,caught}));`)).toEqual({trace:'key',caught:'TypeError'});
 const [done,context]=run(`let trace='',caught='';try{(${base})[(trace='key','x')]+=(trace='rhs',1);}catch(error){caught=error.name;}`);expect(context.value.scope.trace).toMatchObject({value:'key'});if(hasExecutionBoundary(done))expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});else{expect(done).toBe(Undefined);expect(context.value.scope.caught).toMatchObject({value:'TypeError'});}
});
test('review both converted primitive type choices dispatch separately after both effects',()=>{
 const source=`let trace='';const left={valueOf(){trace=trace+'l';return flag?'L':2;}};const right={valueOf(){trace=trace+'r';return other?'R':3;}};let value=left;value+=right;const proof=trace==='lr'&&(flag?(other?value==='LR':value==='L3'):(other?value==='2R':value===5));`;
 for(const flag of [false,true])for(const other of [false,true])expect(native(`const flag=${flag},other=${other};`+source+'process.stdout.write(JSON.stringify(proof));')).toBe(true);
 expect(normal(source,{flag:ESBoolean(),other:ESBoolean()}).value.scope.proof).toMatchObject({value:true});
});
test('review ordinary conversion reads methods in order and invokes original receivers',()=>{
 expect(native(`let trace='';const left={get valueOf(){trace+='v';return function(){if(this!==left)throw 'receiver';trace+='V';return {};};},get toString(){trace+='s';return function(){if(this!==left)throw 'receiver';trace+='S';return 'L';};}};const right={get valueOf(){trace+='r';return function(){if(this!==right)throw 'receiver';trace+='R';return 2;};}};const value=left+right;process.stdout.write(JSON.stringify({trace,value}));`)).toEqual({trace:'vVsSrR',value:'L2'});
 const box=ESObject({trace:ESString('')}),left=ESObject({}),right=ESObject({});
 const leftValue=ESFunction(function*(self,_args,context){expect(self).toBe(left);return tuple(ESObject({}),append(box,context,'V'));});
 const leftString=ESFunction(function*(self,_args,context){expect(self).toBe(left);return tuple(ESString('L'),append(box,context,'S'));});
 const rightValue=ESFunction(function*(self,_args,context){expect(self).toBe(right);return tuple(ESNumber(2),append(box,context,'R'));});
 left.propertyAccess={read(name,context){if(name==='valueOf')return [leftValue,append(box,context,'v')];if(name==='toString')return [leftString,append(box,context,'s')];return undefined;},write(){return undefined;}};
 right.propertyAccess={read(name,context){if(name==='valueOf')return [rightValue,append(box,context,'r')];return undefined;},write(){return undefined;}};
 const context=normal('const value=left+right;',{left,right});expect(context.value.scope.value).toMatchObject({value:'L2'});expect(getProperties(box,context).trace).toMatchObject({value:'vVsSrR'});
});
test('review addition symbol lookup uses key identity and traverses actual current prototype',()=>{
 const valueOf=ESFunction(function*(_self,_args,context){return tuple(ESNumber(2),context);}),fake=ESFunction(function*(){throw Error('excluded hook cannot execute');});
 const input=ESObject({valueOf});input.wellKnownSymbols=new Map([[{name:'Symbol.toPrimitive'},fake]]);
 expect(normal('const value=input+1;',{input}).value.scope.value).toMatchObject({value:3});
 const parent=ESObject({});parent.wellKnownSymbols=new Map([[toPrimitiveSymbol,fake]]);input.prototype=parent;
 const [done,context]=run(`let trace='';const left={valueOf(){trace='left';return 1;}};const value=left+input;`,{input});expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});expect(context.value.scope.trace).toMatchObject({value:'left'});
});
test('review addition typed symbol lookup retains cycles and explicit unknown prototype stops',()=>{
 for(const category of ['cycle','unknown']){const input=ESObject({valueOf:ESFunction(function*(){throw Error('conversion must not execute');})});if(category==='cycle')input.prototype=input;else input.unmodeledPrototype='review unknown prototype';
 const [done,context]=run(`let trace='';let value=1;value+=(trace='right',input);`,{input});expect(done).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});expect(context.value.scope.trace).toMatchObject({value:'right'});expect(context.value.scope.value).toMatchObject({value:1});}
});
test('review captured eval reference follows ECMAScript and whole Test262 despite pinned Node divergence',()=>{
 // ECMA262 2025 13.15.2 retains lRef from step1 for PutValue at step8.
 // Native V8 in the pinned release redirects this write to the new eval binding.
 const file=loadTest262('language/expressions/compound-assignment/S11.13.2_A6.4_T1.js');runTest262Variant(file,'sloppy');
 expect(native(`const vm=require('vm'),source=${JSON.stringify(loadTest262('language/expressions/compound-assignment/S11.13.2_A6.4_T1.js').contents)};const results=[];for(const wrap of [x=>x,x=>'(function(){'+x+'})()',x=>'(function(exports,require,module){'+x+'})({},{},{})']){try{vm.runInNewContext(wrap(source),{$ERROR(message){throw Error(message);}});results.push('normal');}catch(error){results.push(error.message);}}process.stdout.write(JSON.stringify(results));`)).toEqual(Array(3).fill('#1: innerX === 2. Actual: 4'));
 const source=`function outer(){var x=3;var innerX=(function(){x+=(eval('var x=2;'),1);return x;})();return [innerX,x];}const observed=outer();`;
 expect(native(source+'process.stdout.write(JSON.stringify(observed));')).toEqual([4,3]);
 const context=normal(source+'const proof=observed[0]===2&&observed[1]===4;');expect(context.value.scope.proof).toMatchObject({value:true});
});
for(const category of ['partial','cycle'])test('review reached ordinary method lookup preserves typed stopped siblings '+category,()=>{
 const input=ESObject({});input.wellKnownSymbols=new Map([[toPrimitiveSymbol,Undefined]]);
 input.prototype=category==='cycle'?input:Object.assign(ESObject({}),{unknownProperties:'review inherited methods',modeledPrototype:true});
 const [done]=run(`let trace='',caught=false,value=1;try{value+=(trace='rhs',flag?input:2);}catch(error){caught=true;}`,{input,flag:ESBoolean()});
 expect(isForkedCompletion(done)).toBe(true);if(!isForkedCompletion(done))throw Error('Expected fork');expect(done.consequent[0]).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});expect(done.consequent[1].value.scope.trace).toMatchObject({value:'rhs'});expect(done.consequent[1].value.scope.caught).toMatchObject({value:false});expect(done.alternate[0]).toBe(Undefined);expect(done.alternate[1].value.scope.value).toMatchObject({value:3});
});
for(const category of ['partial','cycle'])test('review own conversion method does not preflight unused prototype '+category,()=>{
 const input=ESObject({valueOf:ESFunction(function*(_self,_args,context){return tuple(ESNumber(4),context);})});input.wellKnownSymbols=new Map([[toPrimitiveSymbol,Undefined]]);
 input.prototype=category==='cycle'?input:Object.assign(ESObject({}),{unknownProperties:'review inherited methods',modeledPrototype:true});
 const context=normal('const value=input+1;',{input});expect(context.value.scope.value).toMatchObject({value:5});
});
test('review conditional prototype lookup keeps normal and unsupported conversion histories',()=>{
 const flag=ESBoolean(),input=ESObject({}),bad=Object.assign(ESObject({}),{unknownProperties:'review conditional method prototype',modeledPrototype:true});
 const good=ESObject({valueOf:ESFunction(function*(self,_args,context){expect(self).toBe(input);return tuple(ESNumber(4),context);})});
 input.wellKnownSymbols=new Map([[toPrimitiveSymbol,Undefined]]);input.prototype=selectValue(flag,bad,good,[]);
 const [done]=run(`let trace='',value=1,caught=false;try{value+=(trace='rhs',input);}catch(error){caught=true;}`,{input,flag});
 expect(isForkedCompletion(done)).toBe(true);if(!isForkedCompletion(done))throw Error('Expected fork');expect(done.consequent[0]).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});expect(done.consequent[1].value.scope.trace).toMatchObject({value:'rhs'});expect(done.consequent[1].value.scope.value).toMatchObject({value:1});expect(done.consequent[1].value.scope.caught).toMatchObject({value:false});expect(done.alternate[0]).toBe(Undefined);expect(done.alternate[1].value.scope.value).toMatchObject({value:5});
});
test('review fallback lookup observes newly installed own method without consulting unused partial prototype',()=>{
 const input=ESObject({});input.wellKnownSymbols=new Map([[toPrimitiveSymbol,Undefined]]);input.prototype=Object.assign(ESObject({}),{unknownProperties:'review fallback prototype',modeledPrototype:true});
 const source=`let trace='';input.valueOf=function(){trace=trace+'v';this.toString=function(){trace=trace+'s';return 'late';};return {};};const result=input+2;const proof=result==='late2'&&trace==='vs';`;
 expect(native('const input=Object.create(null);'+source+'process.stdout.write(JSON.stringify(proof));')).toBe(true);expect(normal(source,{input}).value.scope.proof).toMatchObject({value:true});
});
