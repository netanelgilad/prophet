import {booleanIdentity} from "../src/symbolic/boolean-identity";
import {ESNumber} from "../src/types";
import {evaluateCode,nodeInitialExecutionContext} from "../src";
import {setVariablesInScope} from "../src/execution-context/ExecutionContext";
import {ESBoolean} from "../src/boolean/ESBoolean";
import {assume,resolveBoolean} from "../src/symbolic";
import {TESBoolean,Undefined} from "../src/types";
import {assertPinnedNode,compareModule} from "./commonjs/oracle";

beforeAll(assertPinnedNode);

for(const [title,source] of [
  ["a cycle occurs precisely when the chosen links meet",`
    function A(){} function B(){} function C(){} function D(){}
    const set=Object.setPrototypeOf;
    A.a=1; D.d=4;
    if(x)set(A,B);else set(A,C);
    if(y)set(B,D);else set(C,D);
    let observed=false;
    try{set(D,A);}catch(e){observed=e instanceof TypeError;}
    const proof=x===y ? observed && A.d===4 && !("a" in D)
                      : !observed && A.d===undefined && D.a===1;
  `],
  ["branch inversion yields equality",`
    const observed=x ? y : !y;
    const proof=observed ? x===y : x!==y;
  `],
  ["two swaps cancel exactly when their controls agree",`
    let left=true;
    if(x)left=!left;
    if(y)left=!left;
    const observed=left;
    const proof=left===(x===y);
  `]
])test(title,()=>{
  const X=ESBoolean(),Y=ESBoolean();
  const [done,ctx]=evaluateCode(source+"const impossible=!proof;",setVariablesInScope(nodeInitialExecutionContext,{x:X,y:Y}));
  expect(done).toBe(Undefined);
  const {proof,observed,impossible}=ctx.value.scope;
  for(const x of [false,true])for(const y of [false,true]){
    expect(compareModule("const x="+x+",y="+y+";"+source+"module.exports=proof && observed===(x===y);").loaded)
      .toMatchObject({value:true});
    const facts=assume(assume([],X,x),Y,y);
    expect(resolveBoolean(observed as TESBoolean,facts)).toBe(x===y);
    expect(resolveBoolean(proof as TESBoolean,facts)).toBe(true);
  }
  expect(resolveBoolean(observed as TESBoolean)).toBeUndefined();
  expect(proof).toMatchObject({value:true});
  expect(impossible).toMatchObject({value:false});
});

function equal(left:TESBoolean,right:TESBoolean):TESBoolean {
  return {...ESBoolean(),expression:{kind:"strict-equal",left,right}};
}
function not(operand:TESBoolean):TESBoolean {
  return {...ESBoolean(),expression:{kind:"not",operand}};
}

test("four independent inputs can prove constants while a flipped branch stays mixed",()=>{
  const [a,b,c,d,e]=Array.from({length:5},()=>ESBoolean());
  const left=equal(equal(a,b),equal(c,d));
  const right=equal(equal(d,b),equal(c,a));
  expect(booleanIdentity(equal(left,right))).toBe(true);
  expect(booleanIdentity(equal(left,not(right)))).toBe(false);
  expect(booleanIdentity(equal(left,{...ESBoolean(),expression:{
    kind:"select",condition:a,consequent:right,alternate:not(right)
  }}))).toBeUndefined();
  // Even a tautology involving five inputs must defer to other reasoners.
  const fifth=equal(left,e);
  expect(booleanIdentity(equal(fifth,fifth))).toBeUndefined();
  expect(booleanIdentity(equal(a,b))).toBeUndefined();
});

test("limits, cycles and unsupported equality operands cannot manufacture a proof",()=>{
  let deep=ESBoolean(true);
  for(let i=0;i<12;i++)deep=not(deep);
  expect(booleanIdentity(deep)).toBe(true);
  expect(booleanIdentity(not(deep))).toBeUndefined();
  const cyclic=ESBoolean();
  cyclic.expression={kind:"not",operand:cyclic};
  expect(booleanIdentity(cyclic)).toBeUndefined();
  const wide=(depth:number):TESBoolean=>depth?equal(wide(depth-1),wide(depth-1)):ESBoolean(true);
  expect(booleanIdentity(not(wide(5)))).toBe(false);
  expect(booleanIdentity(not(not(wide(5))))).toBeUndefined();
  const number=ESNumber();
  expect(booleanIdentity({...ESBoolean(),expression:{kind:"strict-equal",left:number,right:number}})).toBeUndefined();
});
