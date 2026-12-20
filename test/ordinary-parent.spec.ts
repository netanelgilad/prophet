import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { ExecutionContext, setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { opaqueReference } from "../src/execution-context/opaque-reference";
import { getObjectPrototype, prototypeOf } from "../src/Object/prototype";
import { ESObject } from "../src/Object";
import { installErrorStackHooks } from "../src/node/error-stack";
import { resolveBoolean } from "../src/symbolic";
import { ESNumber, ESNull, TESBoolean, Undefined } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";
beforeAll(assertPinnedNode);

for(const source of [
  `const x={k:1}, alias=x, p={n:7}, c=Object.create(x), b=Object.create(null);
    const r=Object.setPrototypeOf(alias,p);
    p.n=9;
    const linked=c.n===9&&"n" in x&&!x.hasOwnProperty("n")&&Object.getPrototypeOf(alias)===p;
    Object.setPrototypeOf(x,b);b.n=4;
    const proof=linked&&r===x&&c.n===4&&alias.k===1&&!(x instanceof Object)&&Reflect.getPrototypeOf(x)===b;`,
  `const a={x:4},b={};
    Object.defineProperty(b,"y",{get:function(){return this.x+1;}});
    Object.defineProperty(b,"locked",{value:1});
    Object.setPrototypeOf(a,b);a.locked=2;let caught=false;
    try{(function(){"use strict";a.locked=3;})();}catch(e){caught=e instanceof TypeError;}
    const proof=a.y===5&&a.locked===1&&caught&&a.__proto__===b;`,
  `const o={tag:1},p={x:3,tag:2};
    Object.setPrototypeOf(o,p);o.local=7;delete o.local;
    Object.defineProperty(o,"newKey",{value:2,configurable:true});
    Object.defineProperty(o,"newKey",{value:4});
    let names="";for(const k in o)names+=k;
    const proof=o.x===3&&o.newKey===4&&names==="tagx"&&Object.getOwnPropertyNames(o).join(",")==="tag,newKey";`,
  `function C(){}const p={};C.prototype=p;
    const x={};Object.setPrototypeOf(x,p);const was=x instanceof C;
    Object.setPrototypeOf(x,null);x.__proto__=9;
    const proof=was&&!(x instanceof C)&&Object.getPrototypeOf(x)===null&&x.__proto__===9&&!('toString' in x);`,
  `const o={},x={};Object.setPrototypeOf(o,x);let n=0;
    try{Object.setPrototypeOf(x,o);}catch(e){if(e instanceof TypeError)n++;}
    Object.setPrototypeOf(o,null);Object.setPrototypeOf(x,o);
    const proof=n===1&&Object.getPrototypeOf(o)===null&&Object.getPrototypeOf(x)===o;`,
  `let n=0;const x=Symbol();try{Object.setPrototypeOf({},x);}catch(e){if(e instanceof TypeError)n++;}
    const proof=Object.setPrototypeOf(x,{})===x&&n===1;`
])test("ordinary parent changes "+source,()=>{
  expect(compareModule(source+"module.exports=proof;").loaded).toMatchObject({value:true});
});

for(const source of [
  `const old={x:1},o=Object.create(old),p={x:2},c=Object.create(o);
    if(g)Object.setPrototypeOf(o,p);
    o.k=4;delete o.k;
    const changed=Object.getPrototypeOf(o)===p;
    const proof=g?changed&&c.x===2:!changed&&c.x===1;`,
  `const a={},b={},c={};if(g)Object.setPrototypeOf(a,b);else Object.setPrototypeOf(b,c);
    let changed=false;try{Object.setPrototypeOf(b,a);}catch(e){changed=e instanceof TypeError;}
    const proof=g?changed&&Object.getPrototypeOf(b)===Object.prototype:!changed&&Object.getPrototypeOf(b)===a;`,
  `const a={},b={},x={};Object.defineProperty(b,"v",{value:43});Object.setPrototypeOf(x,g?a:b);
    x.v=2;const changed=x.hasOwnProperty("v");const proof=g?changed&&x.v===2:!changed&&x.v===43;`,
  `const a={},b={},p={n:1};Object.setPrototypeOf(g?a:b,p);
    const changed="n" in a;const proof=g?changed&&!("n" in b):!changed&&("n" in b);`,
  `const x={},p={a:3};Object.setPrototypeOf(x,g?p:null);let keys="";
    for(const key in x)keys+=key;
    const changed=x instanceof Object;const proof=g?changed&&keys==="a":!changed&&keys==="";`
])test("correlated ordinary links "+source,()=>{
  for(const g of [true,false])expect(compareModule("const g="+g+";"+source+"module.exports=proof;").loaded).toMatchObject({value:true});
  const [done,ctx]=evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,{g:ESBoolean()}));
  expect(done).toBe(Undefined);
  expect(resolveBoolean(ctx.value.scope.proof as TESBoolean,ctx.value.knowledge)).toBe(true);
  expect(resolveBoolean(ctx.value.scope.changed as TESBoolean,ctx.value.knowledge)).toBeUndefined();
});

test("prior and later internal links survive across independent continuations",()=>{
  const o=ESObject(),p=ESObject();
  const initial=setVariablesInScope(nodeInitialExecutionContext,{o,p});
  const [done,after]=evaluateCode("Object.setPrototypeOf(o,p);",initial);
  const [reset,last]=evaluateCode("Object.setPrototypeOf(o,null);",after);
  expect(done).toBe(Undefined);expect(reset).toBe(Undefined);
  expect(prototypeOf(o,last)).toBe(ESNull);
  expect(prototypeOf(o,after)).toBe(p);
  expect(prototypeOf(o,initial)).toBe(getObjectPrototype());
  expect(o.prototype).toBeUndefined();
});

for(const mode of ["opaque","opaque parent","partial ancestor","malformed ancestor","prototype getter","entry getter","cyclic link","bad condition"]){
  test("unverified "+mode+" keeps the ordinary sibling",()=>{
    const o=ESObject(),p=ESObject(),q=ESObject(),entry:any={properties:p.properties};
    let reads=0;
    function trap(){reads++;throw Error("host accessor");}
    if(mode==="opaque")opaqueReference(o);
    if(mode==="opaque parent")opaqueReference(p);
    if(mode==="partial ancestor")p.prototype=opaqueReference(ESObject());
    if(mode==="malformed ancestor")p.prototype=ESNumber(7);
    if(mode==="prototype getter")Object.defineProperty(p,"prototype",{get:trap});
    if(mode==="entry getter")Object.defineProperty(entry,"functionPrototype",{get:trap});
    if(mode==="cyclic link")p.prototype=p;
    if(mode==="bad condition")entry.functionPrototype={type:"choice",expression:{kind:"select",consequent:p,alternate:ESNull}};
    const context=ExecutionContext({...nodeInitialExecutionContext.value,heap:new Map([[p,entry]])});
    const [done]=evaluateCode(`if(g)Object.setPrototypeOf(o,p);else Object.setPrototypeOf(q,{});const proof=Object.getPrototypeOf(q)!==Object.prototype;`,
      setVariablesInScope(context,{o,p,q,g:ESBoolean()}));
    expect(reads).toBe(0);
    if(!isForkedCompletion(done))throw Error("no guarded stop");
    expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
    expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
  });
}

test("stack capture cannot assume the initial ordinary parent after reassignment",()=>{
  const [done]=evaluateCode(`const o={};Error.stackTraceLimit=0;Object.setPrototypeOf(o,{});
    Error.captureStackTrace(o);`,installErrorStackHooks(nodeInitialExecutionContext));
  expect(done).toMatchObject({kind:"unsupported",message:expect.stringContaining("Error.captureStackTrace")});
});

test("stack capture follows the current branch even after a prototype join",()=>{
  const initial=setVariablesInScope(installErrorStackHooks(nodeInitialExecutionContext),{g:ESBoolean()});
  const [done]=evaluateCode(`const o={};Error.stackTraceLimit=0;
    if(g)Object.setPrototypeOf(o,{});
    Error.captureStackTrace(o);
    const proof=Object.getPrototypeOf(o)===Object.prototype;`,initial);
  if(!isForkedCompletion(done))throw Error("missing stack sibling");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

for(const source of ["raw null","heap null","false link","entry trap","inherited entry","custom table"]){
  test("an unclassified wrapper cannot authorize a link change: "+source,()=>{
    const o=ESObject(),p=ESObject(),entry:any={properties:o.properties};
    let reads=0;
    if(source==="raw null")(o as any).prototype=null;
    if(source==="heap null")entry.functionPrototype=null;
    if(source==="false link")entry.functionPrototype=false;
    if(source==="entry trap")Object.defineProperty(entry,"unknown",{enumerable:true,get(){reads++;throw Error("host getter");}});
    if(source==="inherited entry")Object.setPrototypeOf(entry,{functionPrototype:p});
    if(source==="custom table")entry.properties=[];
    const initial=ExecutionContext({...nodeInitialExecutionContext.value,heap:new Map([[o,entry]])});
    const [done]=evaluateCode("Object.setPrototypeOf(o,p);",setVariablesInScope(initial,{o,p}));
    expect(reads).toBe(0);
    expect(done).toMatchObject({kind:"unsupported"});
  });
}

for(const field of ["flag value","invalid boolean","boolean branches","operator","operand","guard id",
  "guard knowledge","wrong comparison","wrong negation","wrong refinement"]){
  test("inspect internal link guard records before solving "+field,()=>{
    let reads=0;
    function trap(){reads++;throw Error("unexpected host accessor");}
    const parent=ESObject(),flag:any=ESBoolean(),left=ESNumber(2);
    const compare:any={kind:"compare",left,right:ESNumber(3),operator:"<"};
    flag.expression=compare;
    if(field==="flag value")Object.defineProperty(flag,"value",{enumerable:true,get:trap});
    if(field==="invalid boolean")flag.value=123;
    if(field==="boolean branches")flag.expression={kind:"select",condition:ESBoolean(),consequent:left,alternate:ESNumber(4)};
    if(field==="operator"){
      delete compare.operator;
      Object.setPrototypeOf(compare,{get operator(){return trap();}});
    }
    if(field==="operand")Object.defineProperty(left,"value",{enumerable:true,get:trap});
    if(field==="guard id")Object.defineProperty(flag,"id",{enumerable:true,get:trap});
    if(field==="guard knowledge")Object.defineProperty(left,"knowledge",{enumerable:true,get:trap});
    if(field==="wrong comparison")compare.left=ESBoolean(true);
    if(field==="wrong negation")flag.expression={kind:"not",operand:ESNumber(1)};
    if(field==="wrong refinement")compare.refinement=ESNumber(1);
    const entry:any={properties:parent.properties,functionPrototype:{type:"choice",expression:{
      kind:"select",condition:flag,consequent:ESObject(),alternate:ESNull}}};
    const context=ExecutionContext({...nodeInitialExecutionContext.value,heap:new Map([[parent,entry]])});
    const [done]=evaluateCode("Object.setPrototypeOf({},parent);",setVariablesInScope(context,{parent}));
    expect(reads).toBe(0);
    expect(done).toMatchObject({kind:"unsupported"});
  });
}

test("a guarded numeric comparison still selects a live ordinary link",()=>{
  const [done,current]=evaluateCode(`
    const p={},target={},ancestor={x:2};
    if(n<3)Object.setPrototypeOf(p,ancestor);
    Object.setPrototypeOf(target,p);
    const proof=n<3?target.x===2:target.x===undefined;
  `,setVariablesInScope(nodeInitialExecutionContext,{n:ESNumber()}));
  expect(done).toBe(Undefined);
  expect(current.value.scope.proof).toMatchObject({value:true});
});

for(const mode of ["array entry","flag array","iterator","array method","fact getter","subject getter",
  "subject value","order endpoint","order strict","bad subject","missing fact"]){
  test("supplied prototype guard facts use ordinary records: "+mode,()=>{
    let reads=0;
    function trap(){reads++;throw Error("unexpected fact read");}
    const operand=ESNumber(),flag=ESBoolean(),parent=ESObject();
    const subject=ESNumber(),fact:any={kind:"finite",subject},facts=[fact];
    if(mode==="array entry"||mode==="flag array")Object.defineProperty(facts,"0",{get:trap});
    if(mode==="iterator")Object.defineProperty(facts,Symbol.iterator,{get:trap});
    if(mode==="array method")Object.defineProperty(facts,"some",{get:trap});
    if(mode==="fact getter")Object.defineProperty(fact,"kind",{get:trap});
    if(mode==="subject getter")Object.defineProperty(fact,"subject",{get:trap});
    if(mode==="subject value")Object.defineProperty(subject,"value",{get:trap});
    if(mode==="bad subject")fact.subject=ESBoolean();
    if(mode==="missing fact")delete facts[0];
    if(mode.startsWith("order")){
      Object.assign(fact,{kind:"order",left:operand,right:subject,strict:true});
      Object.defineProperty(fact,mode==="order strict"?"strict":"right",{get:trap});
    }
    if(mode==="flag array")flag.knowledge=facts;else operand.knowledge=facts;
    flag.expression={kind:"compare",operator:"<",left:operand,right:ESNumber(7)};
    const entry:any={properties:parent.properties,functionPrototype:{type:"choice",expression:{
      kind:"select",condition:flag,consequent:ESObject(),alternate:ESNull}}};
    const context=ExecutionContext({...nodeInitialExecutionContext.value,heap:new Map([[parent,entry]])});
    const [done]=evaluateCode("Object.setPrototypeOf({},parent);",setVariablesInScope(context,{parent}));
    expect(reads).toBe(0);
    expect(done).toMatchObject({kind:"unsupported"});
  });
}

test("bounded numeric facts on joined links do not rule out either side",()=>{
  const [done,after]=evaluateCode(`
    const n=Math.random(),a={},b={},p={x:1};
    if(n<0.5)Object.setPrototypeOf(a,p);
    Object.setPrototypeOf(b,a);
    const changed=b.x===1;
    const proof=n<0.5?changed:!changed;
  `,nodeInitialExecutionContext);
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
  expect(resolveBoolean(after.value.scope.changed as TESBoolean,after.value.knowledge)).toBeUndefined();
});
