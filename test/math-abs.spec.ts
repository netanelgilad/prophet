import { execFileSync } from "child_process";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESObject } from "../src/Object";
import { toPrimitiveSymbol } from "../src/Object/wellKnownSymbols";
import { isFiniteNumber, notNaN } from "../src/symbolic";
import { Any, ESNumber, TESNumber, Undefined } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
function run(source: string, inputs: Record<string, Any> = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, inputs));
}
function normal(source: string, inputs: Record<string, Any> = {}) {
  const [done, ctx] = run(source, inputs);
  expect(done).toBe(Undefined);
  return ctx.value.scope;
}

test("Math.abs agrees with Node across numeric limits and primitive coercions", () => {
  const expressions=["","-0","0","-1","1.75","-0.5","-5e-324","-1.7976931348623157e308",
    "-2147483648","-9007199254740991","NaN","-Infinity","Infinity","undefined","null","true","false",
    "'-0'","'bad'","'  -25.5 '","'0xff'","''"].map(arg=>"Math.abs("+arg+")");
  const expected=JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["--no-global-search-paths","-e","process.stdout.write(JSON.stringify(["+expressions.join(",")+"].map(x=>Object.is(x,-0)?'-0':String(x))));"],
    {encoding:"utf8",timeout:10000}));
  const values=expressions.map(expr=>(normal("const n="+expr+";").n as TESNumber).value);
  expect(values.map(x=>Object.is(x,-0)?"-0":String(x))).toEqual(expected);
});

test("Math.abs has stable identity and metadata and is not a constructor",()=>{
  expect(compareModule(`
    const f=Math.abs, receiver={valueOf(){throw 1;}};
    let caught=false;
    try{new f(-1);}catch(e){caught=e instanceof TypeError;}
    module.exports=caught&&f===Math.abs&&f.name==="abs"&&f.length===1&&
      f.prototype===undefined&&f.call(receiver,-2)===2;
  `).loaded).toMatchObject({value:true});
});

test("Math.abs evaluates all arguments before converting the first, with fallback and abrupt effects",()=>{
  expect(compareModule(`
    let s="";
    const arg={valueOf(){s+="v";return this;},toString(){s+="s";return "-2";}};
    const x=Math.abs((s+="a",arg),(s+="b",{valueOf(){throw 9;}}));
    try{Math.abs({valueOf(){throw 7;},toString(){s+="wrong";}});}catch(e){s+=e;}
    try{Math.abs({valueOf(){return this;},toString(){return this;}});}catch(e){if(e instanceof TypeError)s+="t";}
    module.exports=x===2&&s==="abvs7t";
  `).loaded).toMatchObject({value:true});
});

test("Math.abs preserves finite path correlations including NaN and opposite zero signs",()=>{
  const state=normal(`
    const a=Math.abs(flag?-0:0);
    const b=Math.abs({valueOf(){return flag?"-7":NaN;}});
    const c=Math.abs(flag);
    const proof=flag?b===7&&c===1:b!==b&&c===0;
    const uncertain=b===7;
  `,{flag:ESBoolean()});
  expect(Object.is((state.a as TESNumber).value,0)).toBe(true);
  expect(state.proof).toMatchObject({value:true});
  expect(state.uncertain).toMatchObject({value:undefined});
});

test("Math.abs does not invent ordering for a number that may be NaN",()=>{
  const x=ESNumber();
  const state=normal(`const a=Math.abs(x), b=Math.abs(a);
    const nonnegative=a>=0, same=a===a, ordered=a>=x;`,{x});
  const a=state.a as TESNumber;
  expect(a.expression).toMatchObject({kind:"unary",operator:"Math.abs",operand:x});
  expect(notNaN(a)).toBe(false);
  expect(state.b).toBe(a);
  for(const v of [state.nonnegative,state.same,state.ordered])expect(v).toMatchObject({value:undefined});
});

test("Math.abs folds a sign-crossing range, preserving a tied closed endpoint",()=>{
  const x=ESNumber();
  x.knowledge=[{kind:"order",left:ESNumber(-3),right:x,strict:true},
    {kind:"order",left:x,right:ESNumber(3),strict:false}];
  const state=normal(`const a=Math.abs(x);
    const proof=a>=0&&a>=x&&a<=3&&a===Math.abs(a);
    const uncertain=a<3, same=a===x;`,{x});
  expect(isFiniteNumber(state.a as TESNumber)).toBe(true);
  expect(state.proof).toMatchObject({value:true});
  expect(state.uncertain).toMatchObject({value:undefined});
  expect(state.same).toMatchObject({value:undefined});
});

test("Math.abs reflects exact open negative bounds and retains identity only for strict positives",()=>{
  const x=ESNumber();
  x.knowledge=[{kind:"order",left:ESNumber(-5),right:x,strict:true},
    {kind:"order",left:x,right:ESNumber(-2),strict:true}];
  const state=normal(`const a=Math.abs(x), p=-x, q=Math.abs(p), u=Math.random(), v=Math.abs(u);
    const proof=a>2&&a<5&&a>x&&v===u&&v<1;
    const uncertain=v===0;`,{x});
  expect(state.q).toBe(state.p);
  expect(state.v).not.toBe(state.u);
  expect(state.proof).toMatchObject({value:true});
  expect(state.uncertain).toMatchObject({value:undefined});
});

test("Math.abs excludes NaN without excluding infinity on an unbounded ordered input",()=>{
  const x=ESNumber();
  x.knowledge=[{kind:"notNaN",subject:x}];
  const state=normal('const a=Math.abs(x),proof=a>=0&&a>=x,uncertain=a<Infinity;',{x});
  expect(state.proof).toMatchObject({value:true});
  expect(isFiniteNumber(state.a as TESNumber)).toBe(false);
  expect(state.uncertain).toMatchObject({value:undefined});
});

test("Math.abs preserves typed stops beside a normal result and checks late primitive returns",()=>{
  const hook=Object.assign(ESObject(),{wellKnownSymbols:new Map([[toPrimitiveSymbol,ESNumber(-1)]])});
  const [done]=run('let trace="";const n=Math.abs((trace+="a",flag?hook:-1));',{flag:ESBoolean(),hook});
  if(!isForkedCompletion(done))throw Error("expected a fork");
  expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(done.consequent[1].value.scope.trace).toMatchObject({value:"a"});
  expect(done.alternate[1].value.scope.n).toMatchObject({value:1});
  const [stop,state]=run('let trace="";Math.abs({valueOf(){trace+="v";return arg;}});',{arg:{type:"other"}});
  expect(stop).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(state.value.scope.trace).toMatchObject({value:"v"});
});

test("Math.abs preserves an integer domain without losing the int32 minimum magnitude",()=>{
  const x=ESNumber();
  x.knowledge=[{kind:"integer",subject:x},{kind:"order",left:ESNumber(-2147483648),right:x,strict:false},
    {kind:"order",left:x,right:ESNumber(2147483647),strict:false}];
  const state=normal('const a=Math.abs(x), proof=a>=0&&a<=2147483648, endpoint=a===2147483648;',{x});
  const a=state.a as TESNumber;
  expect(a.knowledge!.some(f=>f.kind==="integer"&&f.subject===a)).toBe(true);
  expect(state.proof).toMatchObject({value:true});
  expect(state.endpoint).toMatchObject({value:undefined});
});

test("Math.abs closes both zero signs to positive zero only when the range is exactly zero",()=>{
  const x=ESNumber();
  x.knowledge=[{kind:"order",left:ESNumber(-0),right:x,strict:false},
    {kind:"order",left:x,right:ESNumber(0),strict:false}];
  const state=normal("const a=Math.abs(x);",{x});
  expect(Object.is((state.a as TESNumber).value,0)).toBe(true);
});

test("Math.abs uses both open endpoints for a strict magnitude bound",()=>{
  const x=ESNumber();
  x.knowledge=[{kind:"order",left:ESNumber(-2),right:x,strict:true},
    {kind:"order",left:x,right:ESNumber(2),strict:true}];
  const state=normal("const a=Math.abs(x), proof=a<2, uncertain=a>0;",{x});
  expect(state.proof).toMatchObject({value:true});
  expect(state.uncertain).toMatchObject({value:undefined});
});
