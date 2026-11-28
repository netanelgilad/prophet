import { execFileSync } from 'child_process';
import { evaluateCode, nodeInitialExecutionContext, hasExecutionBoundary } from '../src';
import { setVariablesInScope } from '../src/execution-context/ExecutionContext';
import { Any, ESNumber, TESNumber, Undefined } from '../src/types';
import { ESBoolean } from '../src/boolean/ESBoolean';
import { compareNumbers, assume, Knowledge, OrderFact } from '../src/symbolic';
import { arithmeticNumber } from '../src/symbolic/arithmetic';
import { assertPinnedNode } from './commonjs/oracle';
beforeAll(assertPinnedNode);
function bounded(lower=-100,upper=100,integer=true):TESNumber {
 const n=ESNumber();n.knowledge=[{kind:'finite',subject:n},{kind:'order',left:ESNumber(lower),right:n,strict:false},
 {kind:'order',left:n,right:ESNumber(upper),strict:false}];
 if(integer)n.knowledge=n.knowledge.concat({kind:'integer',subject:n});return n;
}
function run(source:string,inputs:{[name:string]:Any}={x:bounded(),y:bounded(),z:bounded()}) {
 const [completion,context]=evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,inputs));
 expect(hasExecutionBoundary(completion)).toBe(false);expect(completion).toBe(Undefined);return context.value.scope;
}
function proof(source:string,inputs?:{[name:string]:Any}) {
 const scope=run(source,inputs);expect((scope.proof as ReturnType<typeof ESBoolean>).value).toBe(true);return scope;
}
const proofs=[
 'const proof=x+1<y?1+x<y:true;',
 'const proof=x+1<=y?(x+2)-1<=y:true;',
 'const proof=y>x+1?y>(x+2)-1:true;',
 'const proof=x+1<y+2?(x+2)-1<(y+3)-1:true;',
 'const proof=x+1<y && y<=z+2?(x+2)-1<2+z:true;',
 'const proof=x+1<=y && y<z+2?(x+2)-1<2+z:true;',
 'const proof=!(x+1<y)?!((x+2)-1<y):true;',
 'const proof=!(x+1<=y)?!((x+2)-1<=y):true;'
];
proofs.forEach((source,i)=>test('review: exact safe-integer guard reuse '+i,()=>{proof(source);}));
test('review: pinned Node checks equivalent and transitive proofs across boundary assignments',()=>{
 for(const source of proofs) {
  const actual=execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,['-e',`
  let valid=true;for(const x of [-100,-1,0,99,100])for(const y of [-100,0,100])for(const z of [-100,0,100]){
  ${source}valid=valid&&proof;}process.stdout.write(String(valid));`],{encoding:'utf8',timeout:10000,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}});
  expect(actual).toBe('true');
 }
});
test('review: false guard reuse does not imply reverse order for a possibly NaN operand',()=>{
 const x=bounded(),y=ESNumber();const shifted=arithmeticNumber('+',x,ESNumber(1));
 const facts=assume([],compareNumbers(shifted,y,'<'),false);
 const rebuilt=arithmeticNumber('-',arithmeticNumber('+',x,ESNumber(2)),ESNumber(1));
 expect(compareNumbers(rebuilt,y,'<',facts).value).toBe(false);
 expect(compareNumbers(rebuilt,y,'>=',facts).value).toBeUndefined();
 expect(compareNumbers(y,rebuilt,'<=',facts).value).toBeUndefined();
 const native=JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,['-e',
 `process.stdout.write(JSON.stringify([NaN,0].map(y=>[!(1<y),1>=y])));`],{encoding:'utf8'}));
 expect(native).toEqual([[true,false],[true,true]]);
});
test('review: equal numeric bounds never make independent input identities equivalent',()=>{
 const scope=run('const unknown=x+1<y?z+1<y:true;');expect((scope.unknown as ReturnType<typeof ESBoolean>).value).toBeUndefined();
});
test('review: arithmetic guard knowledge stays scoped to its own context',()=>{
 const x=bounded(),y=bounded(),first=arithmeticNumber('+',x,ESNumber(1));
 const comparison=compareNumbers(first,y,'<'),yes=assume([],comparison,true),no=assume([],comparison,false);
 const rebuilt=arithmeticNumber('+',ESNumber(1),x);
 expect(compareNumbers(rebuilt,y,'<',yes).value).toBe(true);
 expect(compareNumbers(rebuilt,y,'<',no).value).toBe(false);
 expect(compareNumbers(rebuilt,y,'<',[]).value).toBeUndefined();
});
test('review: unsafe intermediates cannot justify cancellation across a remembered guard',()=>{
 const maximum=Number.MAX_SAFE_INTEGER;
 const scope=run('const unknown=(x+2)-1<y?x+1<y:true;', {x:bounded(maximum-2,maximum),y:bounded(maximum-1,maximum+1)});
 expect((scope.unknown as ReturnType<typeof ESBoolean>).value).toBeUndefined();
 const native=JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,['-e',
 `const y=9007199254740992;process.stdout.write(JSON.stringify([9007199254740989,9007199254740991].map(x=>(x+2)-1<y?x+1<y:true)));`],{encoding:'utf8'}));
 expect(native).toEqual([true,false]);
});
test('review: fractional rounding keeps a genuinely variable comparison unknown',()=>{
 const scope=run('const unknown=x+1<y?(x+2)-1<y:true;', {x:bounded(-1,1,false),y:bounded(0,3,false)});
 expect((scope.unknown as ReturnType<typeof ESBoolean>).value).toBeUndefined();
 const native=JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,['-e',
 `const y=1.2000000000000002;process.stdout.write(JSON.stringify([0,0.2].map(x=>x+1<y?(x+2)-1<y:true)));`],{encoding:'utf8'}));
 expect(native).toEqual([true,false]);
});
test('review: comparison inference preserves signed-zero values',()=>{
 const zero=ESNumber(-0),other=bounded();
 const scope=proof('const proof=x+0<y?x-0<y:true;const inverse=1/x;', {x:zero,y:other});
 expect(scope.inverse).toMatchObject({value:-Infinity});expect(Object.is(zero.value,-0)).toBe(true);
});
test('review: oversized input knowledge declines optional equivalence without leaking query state',()=>{
 const x=bounded(),y=bounded(),first=arithmeticNumber('+',x,ESNumber(1));
 const facts=assume([],compareNumbers(first,y,'<'),true),rebuilt=arithmeticNumber('+',ESNumber(1),x);
 const extra:Knowledge=Array.from({length:129},()=>({kind:'truth' as 'truth',condition:ESBoolean(),truth:true}));
 expect(compareNumbers(rebuilt,y,'<',facts.concat(extra)).value).toBeUndefined();
 expect(compareNumbers(rebuilt,y,'<',facts).value).toBe(true);
});
test('review: infinite inputs cannot acquire finite cancellation identities',()=>{
 const scope=run('const unknown=x<y?(x+1)-x<y:true;', {x:ESNumber(),y:ESNumber(2)});
 expect((scope.unknown as ReturnType<typeof ESBoolean>).value).toBeUndefined();
 const native=JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,['-e',
 `process.stdout.write(JSON.stringify([0,-Infinity].map(x=>x<2?(x+1)-x<2:true)));`],{encoding:'utf8'}));
 expect(native).toEqual([true,false]);
});
test('review: symbolic signed-zero input remains distinct from addition result',()=>{
 const x=bounded(0,0),scope=run('const added=x+0;const inverse=1/x;const inverseAdded=1/added;', {x});
 // The domain contains both zeros; relational equality must not rewrite x to +0.
 expect((scope.inverse as TESNumber).value).toBeUndefined();
 expect(scope.added).not.toBe(x);
 expect(scope.inverseAdded).not.toBe(scope.inverse);
});
test('review: deep equivalent arithmetic declines the optional normalizer',()=>{
 const x=bounded(),y=bounded();let deep=x;
 for(let i=0;i<12;i++)deep=arithmeticNumber('+',deep,ESNumber(1));
 const facts=assume([],compareNumbers(deep,y,'<'),true);
 const shallow=arithmeticNumber('+',x,ESNumber(12));
 expect(compareNumbers(shallow,y,'<',facts).value).toBeUndefined();
});
test('review: many distinct graph operands decline bounded optional inference',()=>{
 const x=bounded(),y=bounded(),first=arithmeticNumber('+',x,ESNumber(1));
 const facts=assume([],compareNumbers(first,y,'<'),true);
 const unrelated:Knowledge=Array.from({length:33},()=>({kind:'order' as 'order',left:ESNumber(),right:ESNumber(),strict:false}));
 expect(compareNumbers(arithmeticNumber('+',ESNumber(1),x),y,'<',facts.concat(unrelated)).value).toBeUndefined();
});
test('review: dense irrelevant order graph exhausts work conservatively',()=>{
 const x=bounded(),y=bounded(),middle=ESNumber();
 const shifted=arithmeticNumber('+',x,ESNumber(1)),rebuilt=arithmeticNumber('+',ESNumber(1),x);
 const useful:Knowledge=[{kind:'order',left:shifted,right:middle,strict:true},{kind:'order',left:middle,right:y,strict:false}];
 const nodes=Array.from({length:50},()=>ESNumber());
 const irrelevant:OrderFact[]=[];
 for(let i=0;i<50;i+=2)irrelevant.push({kind:'order',left:nodes[i],right:nodes[i+1],strict:false});
 for(let i=0;i<80;i++)irrelevant.push({kind:'order',left:nodes[48],right:nodes[49],strict:false});
 expect(compareNumbers(rebuilt,y,'<',useful.concat(irrelevant)).value).toBeUndefined();
 expect(compareNumbers(rebuilt,y,'<',useful).value).toBe(true);
});
