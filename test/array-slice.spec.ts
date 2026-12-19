import { evaluateCode, nodeInitialExecutionContext } from "../src";
import { symbolicNumberArray } from "../src/array/symbolic";
import { randomNumber } from "../src/symbolic";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { Any, ESNumber, Undefined } from "../src/types";
import { isForkedCompletion } from "../src/execution-context/Completion";
import { compareModule } from "./commonjs/oracle";

function run(source: string, inputs: Record<string, Any> = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, inputs));
}

const prefix = "const slice=Array.prototype.slice;";
for (const source of [
  'const a={0:1,1:2,2:3,length:"3.9"};const b=slice.call(a, true, undefined);module.exports=b.length===2&&b[0]===2&&b[1]===3;',
  'const item={};const a={0:item,2:undefined,length:4,constructor:null};const b=slice.call(a);a[0]=2;module.exports=b[0]===item&&!(1 in b)&&2 in b&&b[2]===undefined&&!(3 in b)&&b.length===4;',
  'Object.prototype[0]=7;const a=[,2];const b=a.slice();module.exports=b.hasOwnProperty("0")&&b[0]===7&&!a.hasOwnProperty("0");',
  'Object.prototype[1]="yes";const a={length:3};const b=slice.call(a,-2,3);module.exports=b.hasOwnProperty("0")&&b[0]==="yes"&&!(b.hasOwnProperty("1"));',
  'let s="";const a={0:1,length:{valueOf(){s+="l";return 3;}}};const b=slice.call(a,{valueOf(){s+="s";a.length=0;return 1;}},{toString(){s+="e";a[2]=8;return "3";}});module.exports=s==="lse"&&b.length===2&&!(0 in b)&&b[1]===8;',
  'const a=[1,2,3];const b=a.slice({valueOf(){a.length=1;return 0;}});module.exports=b.length===3&&b[0]===1&&!(1 in b)&&!(2 in b);',
  'const b=slice.call("a😀!",1,-1);module.exports=b.length===2&&b[0]==="\\ud83d"&&b[1]==="\\ude00";',
  'let s="";try{slice.call(null,{valueOf(){s+="bad";return 0;}});}catch(e){s+=e.name;}module.exports=s==="TypeError";',
  'let s="";try{slice.call({length:-1},{valueOf(){s+="s";throw 7;}},{valueOf(){s+="e";return 0;}});}catch(e){s+=e;}module.exports=s==="s7";',
  'const b=slice.call({length:Infinity,"9007199254740990":42},-1);module.exports=b.length===1&&b[0]===42;',
  'let caught=false;try{slice.call({length:4294967296});}catch(e){caught=e instanceof RangeError;}module.exports=caught;',
  'const a={length:3,0:4,1:5,2:6};const b=slice.call(a,-Infinity,-1.9);module.exports=b.length===2&&b[1]===5&&slice.call(a,Infinity).length===0;'
]) test(source,()=>expect(compareModule(prefix+source).loaded).toMatchObject({value:true}));

for(const code of [
  'const a=[,2];if(flag) Object.prototype[0]=7;const b=a.slice();const proof=flag ? b.hasOwnProperty("0")&&b[0]===7 : !(0 in b);const open=0 in b;',
  'const a={length:flag?2:4,1:5,2:6,3:7};const b=slice.call(a,flag?1:2);const proof=flag ? b[0]===5&&b.length===1 : b[1]===7&&b.length===2;const open=b.length===1;',
  'const a={length:2,0:4,1:6};let calls=0;const b=slice.call(a,0,{valueOf(){calls++;a[1]=8;return flag?undefined:2;}});const proof=calls===1&&(flag?b.length===0:b.length===2&&b[1]===8);const open=b.length===2;'
]) test("correlated "+code,()=>{
  const [value,ctx]=run(prefix+code,{flag:ESBoolean()});
  expect(value).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  expect(ctx.value.scope.open).toMatchObject({value:undefined});
});

test("unresolved bounds preserve completed sibling and prior conversions",()=>{
  const [done]=run(prefix+'let visited=false;const a={length:1,0:4};const b=slice.call(a,{valueOf(){visited=true;return flag?n:0;}});const proof=b[0]===4;',
    {flag:ESBoolean(),n:ESNumber()});
  if(!isForkedCompletion(done))throw Error("expected split");
  expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(done.consequent[1].value.scope.visited).toMatchObject({value:true});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("bounded output and species guards",()=>{
  expect(run(prefix+'const b=slice.call({length:4096});')[1].value.scope.b).toMatchObject({properties:{length:{value:4096}}});
  expect(run(prefix+'slice.call({length:4097});')[0]).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
  expect(run('const a=[1];a.constructor={};a.slice();')[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
});

test("a conversion throw and its normal sibling preserve distinct receiver mutations",()=>{
  const [value,ctx]=run(prefix+`
    const a={length:2,0:1,1:2};
    let caught=false, copy=[];
    try {
      copy=slice.call(a,{valueOf(){a[0]=3;if(flag)throw "stop";return 0;}},
        {valueOf(){a[1]=4;return 2;}});
    } catch(e){caught=e==="stop";}
    const proof=a[0]===3&&(flag?caught&&a[1]===2&&copy.length===0:
      !caught&&a[1]===4&&copy[0]===3&&copy[1]===4);
  `,{flag:ESBoolean()});
  expect(value).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

test("a changed constructor stops after both conversions without invoking species",()=>{
  const [done,ctx]=run(`
    let trace="";
    const a=[1,2];
    a.slice({valueOf(){trace+="s";a.constructor={};return 0;}},
      {valueOf(){trace+="e";return 2;}});
  `);
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(ctx.value.scope.trace).toMatchObject({value:"se"});
});

test("the copy budget is shared across alternatives",()=>{
  const [done]=run(prefix+"slice.call({length:flag?4096:1});",{flag:ESBoolean()});
  if(!isForkedCompletion(done))throw Error("expected split");
  expect(done.consequent[0]).toBe(Undefined);
  expect(done.alternate[0]).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
});

for (const field of ["length", "0"]) test("symbolic slice respects guarded " + field + " in read order", () => {
  const input = symbolicNumberArray({minimumLength: 2, element: randomNumber()});
  input.unmodeledPropertyReads = [field];
  const [done, after] = run(`
    let converted = false;
    const copy = input.slice({valueOf(){converted = true; return 0;}});
    const first = copy[0];
  `, {input});
  expect(done).toMatchObject({type: "ExecutionBoundary", kind: "unsupported"});
  expect(after.value.scope.converted).toMatchObject({value: field !== "length"});
});
