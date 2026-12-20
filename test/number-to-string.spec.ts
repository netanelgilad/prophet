import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { opaqueReference, registerOpaqueStrings } from "../src/execution-context/opaque-reference";
import { ESObject } from "../src/Object";
import { resolveBoolean } from "../src/symbolic";
import { ESNumber, TESBoolean } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

test("primitive and borrowed number rendering agrees with Node across every radix",()=>{
  expect(compareModule(`
    const p=Number.prototype, render=p.toString;
    function boxed(){return this.toString(16);}
    let table="";
    for(let base=2;base<=36;base++)table+=(-123456).toString(base)+" ";
    module.exports=table===${JSON.stringify(Array.from({length:35},(_,i)=>(-123456).toString(i+2)).join(" ")+" ")} &&
      p.toString()==="0" && boxed.call(255)==="ff" && render===(0).toString && render.length===1 &&
      render.name==="toString" && render.call(-0,2)==="0" && render.apply(35,[36])==="z" &&
      (0/0).toString(16)==="NaN" && (1/0).toString()==="Infinity" && (-1/0).toString(2)==="-Infinity" &&
      (1.25).toString(undefined)==="1.25" && (1e21).toString(10)==="1e+21" &&
      Object.prototype.toString.call(2)==="[object Number]" && Object.prototype.toString.call(p)==="[object Number]";
  `).loaded).toMatchObject({value:true});
});

test("all 256 hex pairs match pinned Node through the shared uppercase path",()=>{
  expect(compareModule(`
    var table=[];
    for(var i=0;i<256;++i)table[table.length]="%"+((i<16?"0":"")+i.toString(16)).toUpperCase();
    module.exports=table.join("")===${JSON.stringify(Array.from({length:256},(_,i)=>"%"+i.toString(16).padStart(2,"0").toUpperCase()).join(""))};
  `).loaded).toMatchObject({value:true});
});

test("receiver precedes radix coercion, omitted radix differs from converted undefined",()=>{
  expect(compareModule(`
    const f=Number.prototype.toString;
    let trace="", n=0;
    const r={valueOf(){trace+="v";return {};},toString(){trace+="s";return "16.9";}};
    function arg(){trace+="a";return r;}
    try{f.call({},arg());}catch(e){if(e instanceof TypeError)n++;}
    const text=f.call(255,arg());
    try{f.call(0,{valueOf(){throw 42;}});}catch(e){if(e===42)n++;}
    try{f.call(3,{valueOf(){return undefined;}});}catch(e){if(e instanceof RangeError)n++;}
    try{f.call(0,Symbol());}catch(e){if(e instanceof TypeError)n++;}
    try{f.call(1,{valueOf(){return Symbol();}});}catch(e){if(e instanceof TypeError)n++;}
    try{new f();}catch(e){if(e instanceof TypeError)n++;}
    module.exports=n===6 && trace==="aavs" && text==="ff";
  `).loaded).toMatchObject({value:true});
});

test("invalid radices reject before rendering even NaN",()=>{
  expect(compareModule(`
    function invalid(r){try{(0/0).toString(r);}catch(e){return e instanceof RangeError;}return false;}
    module.exports=invalid(-1)&&invalid(1.99)&&invalid(null)&&invalid(false)&&invalid(37)&&
      invalid(1/0)&&invalid(-1/0)&&invalid(0/0)&&invalid("x")&&(35).toString(36.9)==="z";
  `).loaded).toMatchObject({value:true});
});

test("symbolic rendering proves equal representations without losing a counterexample",()=>{
  const [,ctx]=evaluateCode(`
    const value=flag?255:15, base=flag?16:2;
    const text=value.toString(base);
    const proof=(flag?10:2).toString(flag?10:2)==="10" &&
      (flag?text==="ff":text==="1111");
    const uncertain=text==="ff";
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  expect(resolveBoolean(ctx.value.scope.uncertain as TESBoolean)).toBeUndefined();
});

test("conditional conversion failures retain ordered effects beside a valid radix",()=>{
  const [,ctx]=evaluateCode(`
    let n=0,text="",caught=false;
    try{text=(8).toString({valueOf(){n++;return flag?1:2;}});}catch(e){caught=e instanceof RangeError;}
    const proof=n===1 && (flag?caught && text==="":!caught && text==="1000");
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

for(const op of ["f.call(open,2)", "f.call(unknown,2)", "f.call(opaque,2)", "f.call(2,opaque)",
  "f.call(2,open)","f.call(2,unknown)", "f.call(1.1,3)", "f.call(1e25,7)",
  "Number.prototype.toString=1", "delete Number.prototype.toString", "f.name=1", "f.call=1",
  "(1).toFixed(2)", "f.call(2,{valueOf:unknown})"
]) test("unknown numeric operations retain their sibling "+op,()=>{
  const opaque=opaqueReference(ESObject());
  registerOpaqueStrings(opaque,opaque.properties);
  const [done]=evaluateCode(`
    const f=Number.prototype.toString;
    if(flag){${op};}
    const proof=(31).toString(16)==="1f";
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),unknown:{},opaque,open:ESNumber()}));
  if(!isForkedCompletion(done))throw Error("Expected a guarded completion");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("recursive numeric rendering is bounded independently of subsequent calls",()=>{
  const [done]=evaluateCode(`
    const r={valueOf(){return (1).toString(r);}};
    if(flag)(1).toString(r);
    const proof=(1).toString(2)==="1";
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  if(!isForkedCompletion(done))throw Error("Expected a bounded completion");
  expect(done.consequent[0]).toMatchObject({kind:"budget"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("radix effects survive an open number, and invalid radix still throws",()=>{
  const [done]=evaluateCode(`
    let n=0,caught=false;
    try{open.toString({valueOf(){n++;return flag?16:40;}});}catch(e){caught=e instanceof RangeError;}
    const proof=caught && n===1;
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),open:ESNumber()}));
  if(!isForkedCompletion(done))throw Error("Expected a guarded completion");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.consequent[1].value.scope.n).toMatchObject({value:1});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("unknown receiver internal slots cannot prove a catchable failure or coerce the radix",()=>{
  const [done]=evaluateCode(`
    let n=0,caught=false;
    try{Number.prototype.toString.call(flag?opaque:{},{valueOf(){n++;return 2;}});}catch(e){caught=e instanceof TypeError;}
    const proof=caught && n===0;
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),opaque:opaqueReference(ESObject())}));
  if(!isForkedCompletion(done))throw Error("Expected an uncertain receiver");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.consequent[1].value.scope.n).toMatchObject({value:0});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});
