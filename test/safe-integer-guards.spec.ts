import {execFileSync} from 'child_process';
import {evaluateCode,hasExecutionBoundary,nodeInitialExecutionContext} from '../src';
import {setVariablesInScope} from '../src/execution-context/ExecutionContext';
import {Any,ESNumber,TESNumber,Undefined} from '../src/types';
function integer(low=-10,high=10):TESNumber {const n=ESNumber();n.knowledge=[{kind:'integer',subject:n},
 {kind:'order',left:ESNumber(low),right:n,strict:false},{kind:'order',left:n,right:ESNumber(high),strict:false}];return n;}
function run(source:string,inputs:{[name:string]:Any}={x:integer(),y:integer(),z:integer()}) {
 const [completion,context]=evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,inputs));
 expect(hasExecutionBoundary(completion)).toBe(false);expect(completion).toBe(Undefined);return context.value.scope;
}
for(const expression of ['x+1','1+x','(x+2)-1'])test('reuses a safe integer guard for '+expression,()=>{
 const scope=run(`let proof=true;if(x+1<y){proof=${expression}<y;}`);
 expect(scope.proof).toMatchObject({value:true});
});
test('reversed operators and both rebuilt endpoints reuse their comparison',()=>{
 const scope=run('let proof=true;if(x+1<y+2){proof=2+y>1+x;}');expect(scope.proof).toMatchObject({value:true});
});
test('equivalent endpoints participate in transitive strict order',()=>{
 const scope=run('let proof=true;if(x+1<y && y<=z){proof=1+x<z;}');expect(scope.proof).toMatchObject({value:true});
});
test('a false comparison is reused without inventing reverse order for maybe NaN',()=>{
 const scope=run('let proof=true;let reverse=true;if(!(x+1<y)){proof=!(1+x<y);reverse=1+x>=y;}',{x:integer(),y:ESNumber()});
 expect(scope.proof).toMatchObject({value:true});expect(scope.reverse).toMatchObject({value:undefined});
});
test('independent equal-bound inputs never become aliases',()=>{
 const scope=run('let proof=true;if(x+1<z){proof=y+1<z;}');expect(scope.proof).toMatchObject({value:undefined});
});
test('a prior branch fact is not retained for the next opposite query',()=>{
 const scope=run('let first=true;if(x+1<y){first=1+x<y;}let second=true;if(x+1>=y){second=1+x>=y;}const outside=1+x<y;');
 expect(scope.first).toMatchObject({value:true});expect(scope.second).toMatchObject({value:true});expect(scope.outside).toMatchObject({value:undefined});
});
for(const [name,x] of [['fractional',ESNumber()],['unsafe',integer(9007199254740990,9007199254740991)]] as Array<[string,TESNumber]>)test(name+' intermediates cannot be reassociated',()=>{
 const scope=run('let proof=true;if(x<y){proof=(x+4)-4<y;}',{x,y:ESNumber()});expect(scope.proof).toMatchObject({value:undefined});
});
test('comparison equivalence never rewrites stored signed zero',()=>{
 const scope=run('const value=x+0;const proof=1/x===-Infinity && 1/value===Infinity;',{x:ESNumber(-0)});
 expect(scope.proof).toMatchObject({value:true});
});

test('pinned Node witnesses reject unsafe and fractional reassociation',()=>{
 const results=JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,['-e',`
  const pairs=[[9007199254740991,9007199254740992],[9007199254740990,9007199254740992],[0.2,0.2000000000000001]];
  process.stdout.write(JSON.stringify(pairs.map(([x,y])=>[x<y,(x+4)-4<y])));
 `],{encoding:'utf8'}));
 expect(results).toEqual([[true,false],[true,true],[true,false]]);
});
