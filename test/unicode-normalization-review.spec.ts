import {execFileSync} from 'child_process';
import {createHash} from 'crypto';
import {readFileSync} from 'fs';
import {join} from 'path';
import {evaluateCode,nodeInitialExecutionContext,isForkedCompletion,hasExecutionBoundary} from '../src';
import {setVariablesInScope} from '../src/execution-context/ExecutionContext';
import {ESString} from '../src/string/String';
import {ESBoolean} from '../src/boolean/ESBoolean';
import {Any,Undefined,ESNull,ESNumber,WithProperties} from '../src/types';
import {ESObject} from '../src/Object';
import {toPrimitiveSymbol} from '../src/Object/wellKnownSymbols';
import {assertPinnedNode} from './commonjs/oracle';
beforeAll(assertPinnedNode);
const forms=['NFC','NFD','NFKC','NFKD'];
function native(source:string,input:any=null):any {
 return JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,['-e',source],{
  input:JSON.stringify(input),encoding:'utf8',timeout:30000,maxBuffer:32*1024*1024,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}}));
}
function run(source:string,inputs:{[name:string]:Any}={}) {
 return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,inputs));
}
function normalize(input:string,form:string):string {
 const [completion,context]=run('const original=input;const answer=input.normalize(form);const unchanged=original===input;', {input:ESString(input),form:ESString(form)});
 expect(hasExecutionBoundary(completion)).toBe(false);expect(completion===Undefined).toBe(true);
 expect(context.value.scope.unchanged).toMatchObject({value:true});return (context.value.scope.answer as ReturnType<typeof ESString>).value as string;
}
const fixture=join(__dirname,'fixtures/unicode-17.0.0/NormalizationTest.txt');
const bytes=readFileSync(fixture);
const rows=bytes.toString('utf8').split(/\r?\n/).map(line=>line.split('#')[0].trim()).filter(line=>line!==''&&line[0]!=='@')
 .map(line=>line.split(';').slice(0,5).map(field=>field.trim().split(/\s+/).map(code=>String.fromCodePoint(parseInt(code,16))).join('')));
function expectedColumn(form:string,column:number):number {
 return form==='NFC'?(column<3?1:3):form==='NFD'?(column<3?2:4):form==='NFKC'?3:4;
}
test('review official complete normalization fixture is pinned and native verifies every column identity',()=>{
 expect(createHash('sha256').update(bytes).digest('hex')).toBe('5019ffd530751a741900c849c0e010332f142a3612234639bd200b82138a87db');expect(rows.length).toBe(20034);
 const result=native(`const rows=JSON.parse(require('fs').readFileSync(0,'utf8'));let count=0;
 for(const row of rows)for(const form of ['NFC','NFD','NFKC','NFKD'])for(let col=0;col<5;col++){
 const expected=form==='NFC'?row[col<3?1:3]:form==='NFD'?row[col<3?2:4]:form==='NFKC'?row[3]:row[4];
 if(row[col].normalize(form)!==expected)throw Error('Conformance mismatch');count++;}
 process.stdout.write(JSON.stringify({count,unicode:process.versions.unicode,node:process.version}));`,rows);
 expect(result).toEqual({count:400680,unicode:'17.0',node:'v24.21.0'});
});
// NUL is an inert class-zero starter, so no decomposition, ordering or composition
// crosses a row boundary. All 20 identities per official row pass through the VM.
for(const form of forms)for(let column=0;column<5;column++)test('review complete official '+form+' column '+column+' through interpreted normalize',()=>{
 let input='',expected='',count=0;
 function flush(){if(input){expect(normalize(input,form)).toBe(expected);input='';expected='';}}
 for(const row of rows){if(input.length+row[column].length+1>60000)flush();input+=row[column]+'\0';expected+=row[expectedColumn(form,column)]+'\0';count++;}
 flush();expect(count).toBe(20034);
},30000);
const edgeInputs=['a\u0301\u030a','a\u0327\u0301','\u0315\u0300\u0327','\u0301\u0300','\u1100\u1161\u11a8','\uac00\u11a8','\u212b\u0344\u0f73','\u1f82','\ufdfa','\ud800A\udfff','\udc00\ud800','\u{1d15e}','\u034f\u0301','A\u0301\u034f\u030a'];
for(const form of forms)test('review contextual composition, exclusion, Hangul and surrogate controls '+form,()=>{
 const expected=native(`const input=JSON.parse(require('fs').readFileSync(0,'utf8'));process.stdout.write(JSON.stringify(input.texts.map(text=>text.normalize(input.form))));`,{texts:edgeInputs,form});
 edgeInputs.forEach((input,i)=>expect(normalize(input,form)).toBe(expected[i]));
 let lone='';for(let code=0xd800;code<=0xdfff;code++)lone+=String.fromCharCode(code)+'\0';expect(normalize(lone,form)).toBe(lone);
});
test('review inclusive canonical and compatibility expansion maxima',()=>{
 const expected=native(`process.stdout.write(JSON.stringify(['\u1f82'.normalize('NFD'),'\ufdfa'.normalize('NFKD')]));`);
 expect(expected.map((text:string)=>text.length)).toEqual([4,18]);
 expect(normalize('\u1f82'.repeat(65536),'NFD')).toBe(expected[0].repeat(65536));
 expect(normalize('\ufdfa'.repeat(65536),'NFKD')).toBe(expected[1].repeat(65536));
},30000);
test('review reverse-class long combining sequence reorders stably without quadratic insertion work',()=>{
 const input='a'+'\u0315'.repeat(21845)+'\u0300'.repeat(21845)+'\u0327'.repeat(21845);
 expect(input.length).toBe(65536);
 // Keep the full adversarial sequence in one normalization call. Transfer
 // runs instead of large synchronous stdin/stdout payloads on macOS.
 const runs:[string,number][]=[['a',1],['\u0315',21845],['\u0300',21845],['\u0327',21845]];
 const expected=native(`
   const runs=JSON.parse(require('fs').readFileSync(0,'utf8'));
   const input=runs.map(([ch,n])=>ch.repeat(n)).join('');
   const output=[];
   for(const ch of input.normalize('NFD')){
     const last=output[output.length-1];
     if(last && last[0]===ch)last[1]++;
     else output.push([ch,1]);
   }
   process.stdout.write(JSON.stringify(output));`,runs);
 const expand=(items:[string,number][])=>items.map(([ch,n])=>ch.repeat(n)).join('');
 expect(expand(runs)).toBe(input);
 expect(normalize(input,'NFD')).toBe(expand(expected));
},30000);
test('review invalid form and form throws take precedence over open or oversized text after both conversion effects',()=>{
 for(const input of [ESString(),ESString('A'.repeat(65537))]){
 const [completion,context]=run(`let trace='',caught='';try {String.prototype.normalize.call({toString(){trace=trace+'r';return input;}},{toString(){trace=trace+'f';return 'invalid';}});}catch(e){caught=e.name;}finally{trace=trace+'!';}const proof=caught==='RangeError'&&trace==='rf!';`,{input});
 expect(hasExecutionBoundary(completion)).toBe(false);expect(completion===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});
 const [thrown,after]=run(`let trace='',caught='';try {String.prototype.normalize.call({toString(){trace=trace+'r';return input;}},{toString(){trace=trace+'f';throw 'form';}});}catch(e){caught=e;}const proof=caught==='form'&&trace==='rf';`,{input});
 expect(hasExecutionBoundary(thrown)).toBe(false);expect(thrown===Undefined).toBe(true);expect(after.value.scope.proof).toMatchObject({value:true});
 }
});
test('review correlated finite form and receiver choices preserve distinct normal results',()=>{
 const [completion,context]=run(`let trace='';const text=flag?'\u00e9':'\ufb01';const form=flag?'NFD':'NFKC';const answer=String.prototype.normalize.call({toString(){trace=trace+'r';return text;}},{toString(){trace=trace+'f';return form;}});const proof=trace==='rf'&&(flag?answer==='e\u0301':answer==='fi');`,{flag:ESBoolean()});
 expect(hasExecutionBoundary(completion)).toBe(false);expect(completion===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});
});
test('review unsupported open text retains form effects and a completed normalization sibling',()=>{
 const [completion]=run(`let trace='';const text=flag?input:'\u00e9';const answer=String.prototype.normalize.call(text,{toString(){trace='form';return 'NFD';}});trace=answer;`,{flag:ESBoolean(),input:ESString()});
 expect(isForkedCompletion(completion)).toBe(true);if(!isForkedCompletion(completion))throw Error('Expected fork');
 expect(completion.consequent[0]).toMatchObject({type:'ExecutionBoundary',kind:'unsupported'});expect(completion.consequent[1].value.scope.trace).toMatchObject({value:'form'});
 expect(completion.alternate[0]===Undefined).toBe(true);expect(completion.alternate[1].value.scope.trace).toMatchObject({value:'e\u0301'});
});
test('review every Unicode scalar through all four interpreted forms agrees with independent pinned Node',()=>{
 const oracle=native(`const crypto=require('crypto');const forms=['NFC','NFD','NFKC','NFKD'],hashes=forms.map(()=>crypto.createHash('sha256'));let count=0;
 for(let point=0;point<=0x10ffff;point++){if(point>=0xd800&&point<=0xdfff)continue;const text=String.fromCodePoint(point);count++;
 forms.forEach((form,index)=>hashes[index].update(Buffer.from(text.normalize(form)+'\\0','utf16le')));}
 process.stdout.write(JSON.stringify({count,unicode:process.versions.unicode,hashes:hashes.map(hash=>hash.digest('hex'))}));`);
 expect(oracle.count).toBe(1112064);expect(oracle.unicode).toBe('17.0');
 for(let fi=0;fi<forms.length;fi++){
  const hash=createHash('sha256');let batch='',count=0;
  function flush(){if(batch){hash.update(Buffer.from(normalize(batch,forms[fi]),'utf16le'));batch='';}}
  for(let point=0;point<=0x10ffff;point++){if(point>=0xd800&&point<=0xdfff)continue;batch+=String.fromCodePoint(point)+'\0';count++;if(count%16384===0)flush();}
  flush();expect(count).toBe(1112064);expect(hash.digest('hex')).toBe(oracle.hashes[fi]);
 }
},30000);
test('review open form and input budget retain prior effects with normal siblings',()=>{
 for(const [input,form,kind] of [[ESString('é'),ESString(),'unsupported'],[ESString('é'.repeat(65537)),ESString('NFD'),'budget']] as Array<[Any,Any,string]>){
 const [completion]=run(`let trace='',caught=false;try {const answer=String.prototype.normalize.call({toString(){trace=trace+'r';return flag?input:'é';}},{toString(){trace=trace+'f';return flag?form:'NFD';}});trace=answer;}catch(e){caught=true;}finally{trace=trace+'!';}`,{input,form,flag:ESBoolean()});
 expect(isForkedCompletion(completion)).toBe(true);if(!isForkedCompletion(completion))throw Error('Expected fork');
 expect(completion.consequent[0]).toMatchObject({type:'ExecutionBoundary',kind});expect(completion.consequent[1].value.scope.trace).toMatchObject({value:'rf'});expect(completion.consequent[1].value.scope.caught).toMatchObject({value:false});
 expect(completion.alternate[0]===Undefined).toBe(true);expect(completion.alternate[1].value.scope.trace).toMatchObject({value:'e\u0301!'});
 }
});
test('review method capture and call arguments precede receiver and form conversion',()=>{
 const [completion,context]=run(`let trace='';const original=String.prototype.normalize;
 function argument(){trace=trace+'a';return {toString(){trace=trace+'f';return 'NFD';}};}
 const receiver={toString(){trace=trace+'r';String.prototype.normalize=function(){return 'replacement';};return 'é';}};
 const result=original.call(receiver,argument());const proof=trace==='arf'&&result==='e\u0301'&&'é'.normalize()==='replacement';`);
 expect(hasExecutionBoundary(completion)).toBe(false);expect(completion===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});
});
for(const expression of ['[]','function(){}'])test('review deferred exotic form '+expression+' retains receiver conversion',()=>{
 const source=`let trace='';const form=${expression};form.toString=function(){trace=trace+'f';return 'NFD';};const receiver={toString(){trace=trace+'r';return 'é';}};const answer=String.prototype.normalize.call(receiver,form);`;
 expect(native(source+`process.stdout.write(JSON.stringify({trace,answer}));`)).toEqual({trace:'rf',answer:'e\u0301'});
 const [completion,context]=run(source);expect(completion).toMatchObject({type:'ExecutionBoundary',kind:'unsupported',message:'String.normalize array/function form conversion is not yet supported'});
 expect(context.value.scope.trace).toMatchObject({value:'r'});
});
for(const callable of [false,true])test('review nonnull form primitive hook is retained as deferred, callable '+callable,()=>{
 const nativeSource=`let trace='',answer='';const hook=${callable?"function(){trace=trace+'h';return 'NFD';}":'1'};
 const form=Object.create({[Symbol.toPrimitive]:hook});form.toString=function(){trace=trace+'wrong';return 'NFC';};
 try{answer=String.prototype.normalize.call({toString(){trace=trace+'r';return 'é';}},form);}catch(e){answer=e.name;}
 process.stdout.write(JSON.stringify({trace,answer}));`;
 expect(native(nativeSource)).toEqual({trace:callable?'rh':'r',answer:callable?'e\u0301':'TypeError'});
 const [setup,prepared]=run(`let trace='';const form={toString(){trace=trace+'wrong';return 'NFC';}};function hook(){trace=trace+'h';return 'NFD';}`);
 expect(setup===Undefined).toBe(true);
 const proto=ESObject({});proto.wellKnownSymbols=new Map([[toPrimitiveSymbol,callable?prepared.value.scope.hook:ESNumber(1)]]);
 (prepared.value.scope.form as WithProperties).prototype=proto;
 const [completion,context]=evaluateCode(`const answer=String.prototype.normalize.call({toString(){trace=trace+'r';return 'é';}},form);`,prepared);
 expect(completion).toMatchObject({type:'ExecutionBoundary',kind:'unsupported',message:'String.normalize custom Symbol.toPrimitive form conversion is not yet supported'});
 expect(context.value.scope.trace).toMatchObject({value:'r'});
});
for(const nullHook of [false,true])test('review nullish form hook delegates to ordinary conversion '+nullHook,()=>{
 const source=`let trace='';form.toString=function(){trace=trace+'f';return 'NFD';};const answer=String.prototype.normalize.call({toString(){trace=trace+'r';return 'é';}},form);`;
 expect(native(`const form={[Symbol.toPrimitive]:${nullHook?'null':'undefined'}};`+source+`process.stdout.write(JSON.stringify({trace,answer}));`)).toEqual({trace:'rf',answer:'e\u0301'});
 const form=ESObject({});form.wellKnownSymbols=new Map([[toPrimitiveSymbol,nullHook?ESNull:Undefined]]);
 const [completion,context]=run(source,{form});expect(hasExecutionBoundary(completion)).toBe(false);expect(completion===Undefined).toBe(true);
 expect(context.value.scope.trace).toMatchObject({value:'rf'});expect(context.value.scope.answer).toMatchObject({value:'e\u0301'});
});
test('review conversion mutation observes new form method and preserves previously converted text',()=>{
 const source=`let trace='';const form={toString(){throw 'stale form';}};
 const receiver={toString(){trace=trace+'r';form.toString=function(){trace=trace+'f';receiver.toString=function(){throw 'must not reconvert';};return 'NFD';};return 'é';}};
 const answer=String.prototype.normalize.call(receiver,form);const proof=trace==='rf'&&answer==='e\u0301';`;
 expect(native(source+`process.stdout.write(JSON.stringify({trace,answer,proof}));`)).toEqual({trace:'rf',answer:'e\u0301',proof:true});
 const [completion,context]=run(source);expect(hasExecutionBoundary(completion)).toBe(false);expect(completion===Undefined).toBe(true);expect(context.value.scope.proof).toMatchObject({value:true});
});
