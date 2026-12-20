import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { TESString } from "../src/string/String";
import { ESNumber } from "../src/types";

function bounded(low:number,high:number,integer=true){
  const n=ESNumber();
  n.knowledge=[{kind:"order",left:ESNumber(low),right:n,strict:false},
    {kind:"order",left:n,right:ESNumber(high),strict:false}];
  if(integer)n.knowledge=n.knowledge.concat({kind:"integer",subject:n});
  return n;
}

test("one radix digit keeps its unknown value, source and exact length through repeated concatenation",()=>{
  const a=bounded(0,9),b=bounded(0,9);
  const [,ctx]=evaluateCode(`
    const x=a.toString(16.5), y=b.toString(16);
    let text="id-";
    for(let i=0;i<24;i++)text+=i%2?x:y;
    const proof=!!x && !!text && text.length===27 && x.length===1 && x===x;
    const undecided=x===y, literal=x==="0";
  `,setVariablesInScope(nodeInitialExecutionContext,{a,b}));
  const {proof,undecided,literal,x,y,text}=ctx.value.scope;
  expect(proof).toMatchObject({value:true});
  expect(undecided).toMatchObject({type:"boolean",value:undefined});
  expect(literal).toMatchObject({type:"boolean",value:undefined});
  for(const digit of [x,y]){
    const d=digit as TESString;
    expect(d.value).toBeUndefined();
    const e=d.expression;
    if(!e||e.kind!=="binary")throw Error("Lost digit expression");
    expect(e.operator).toBe("Number.prototype.toString");
    expect(e.left=== (digit===x?a:b)).toBe(true);
    expect(e.right).toMatchObject({value:16});
  }
  let node=text as TESString;
  for(let i=23;i>=0;i--){
    const e=node.expression;
    if(!e||e.kind!=="binary"||e.operator!=="+")throw Error("Lost string concatenation");
    expect(e.right===(i%2?x:y)).toBe(true);
    node=e.left as TESString;
  }
  expect(node.value).toBe("id-");
});

for(const [label,n] of Object.entries({negative:bounded(-1,1),wide:bounded(0,2),fraction:bounded(0,1,false)})){
  test("cannot assume one binary digit for "+label,()=>{
    const [done]=evaluateCode('const result=flag?n.toString(2):"skip";',
      setVariablesInScope(nodeInitialExecutionContext,{n,flag:ESBoolean()}));
    if(!isForkedCompletion(done))throw Error("Expected both alternatives");
    expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
    expect(done.alternate[1].value.scope.result).toMatchObject({value:"skip"});
  });
}

test("different bases retain the receiver and normalize the radix after the coercion effects",()=>{
  const n=bounded(0,1);
  const [,ctx]=evaluateCode(`
    let reads=0;
    const x=n.toString({valueOf(){reads++;return 2.9;}});
    const y=n.toString(36);
    const ok=reads===1 && x.length===1 && y.length===1 && !!x.concat(y);
  `,setVariablesInScope(nodeInitialExecutionContext,{n}));
  expect(ctx.value.scope.ok).toMatchObject({value:true});
  for(const key of ["x","y"]){
    const e=(ctx.value.scope[key] as TESString).expression;
    if(!e||e.kind!=="binary")throw Error("Expected digit source");
    expect(e.left===n).toBe(true);
    expect(e.right).toMatchObject({value:key==="x"?2:36});
  }
});
