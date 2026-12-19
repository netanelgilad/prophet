import { execFileSync } from "child_process";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { getProperties } from "../src/execution-context/Heap";
import { ESObject } from "../src/Object";
import { opaqueReference, registerOpaqueStrings } from "../src/execution-context/opaque-reference";
import { resolveBoolean } from "../src/symbolic";
import { Any, ESNull, ESNumber, TESBoolean, Undefined, WithProperties } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
function run(source: string, inputs: Record<string, Any> = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, inputs));
}

function native(source: string, flag = false) {
  return execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath, [
    "-e", "const flag=" + flag + ";\n" + source + ";process.stdout.write(String(proof));"
  ], { encoding: "utf8", timeout: 10000, env: { ...process.env, NODE_OPTIONS: "", NODE_PATH: "" } });
}

for (const [title, source] of [
  ["descriptor flags, inherited fields, own visibility and key order", `
    const map=Object.create({z:{value:99}});
    map.k=Object.create({value:4,writable:true,enumerable:true});
    map[2]={value:2,enumerable:true,configurable:true};
    map.constructor={value:7};
    Object.defineProperty(map,"bad",{value:42});
    const obj=Object.create({k:100},map);
    obj.constructor=0; obj.k=obj.k+1;
    const proof=Object.keys(obj).join(",")==="2,k" && obj.k===5 && obj.constructor===7 &&
      !("z" in obj) && !("bad" in obj) && delete obj[2] && !(2 in obj);
  `],
  ["descriptor conversion snapshots keys but reads later values and visibility after getters", `
    const map={};
    let log="";
    function first(){}
    Object.defineProperty(first,"value",{get:function(){
      log+="a"; delete map.b; map.c={value:7}; map.newKey={value:0};return 1;
    }});
    function last(){}
    Object.defineProperty(last,"value",{get:function(){log+="d";return 2;}});
    map.a=first; map.b=3; map.c=4; map.d=last;
    const obj=Object.create(null,map);
    const proof=log==="ad" && obj.a===1 && obj.b===undefined && obj.c===7 && obj.d===2 && !("newKey" in obj);
  `],
  ["invalid descriptor stops collection at the first abrupt completion", `
    let caught=false, reads=0;
    function descriptor(){}
    Object.defineProperty(descriptor,"value",{get:function(){reads++;return 1;}});
    try{Object.create(null,{a:descriptor,b:0,c:descriptor});}catch(e){caught=e instanceof TypeError;}
    const proof=reads===1 && caught;
  `],
  ["null prototype dictionary and dangerous spellings", `
    const d=Object.create(null), other=Object.create(null);
    const clean=!("constructor" in d) && d.toString===undefined && d.hasOwnProperty===undefined;
    d.__proto__=7; d.constructor=8; d.toString=9; d.hasOwnProperty=10;
    const proof=clean && d!==other && !(d instanceof Object) && Object(d)===d &&
      Object.keys(d).join(",")==="__proto__,constructor,toString,hasOwnProperty" &&
      d.__proto__===7 && Object.prototype.hasOwnProperty.call(d,"__proto__") &&
      delete d.__proto__ && !("__proto__" in d) && !("constructor" in other);
  `],
  ["live inheritance and receiver identity", `
    const parent={n:1, read(){return this.n;}};
    const child=Object.create(parent), grand=Object.create(child);
    parent.n=3;
    const before=grand.read();
    child.n=7;
    const shadow=grand.read();
    delete child.n;
    const proof=before===3 && shadow===7 && grand.read()===3 && grand instanceof Object &&
      "n" in grand && !child.hasOwnProperty("n") && Object.keys(grand).length===0;
  `],
  ["method metadata, aliases and mutability of the constructor property", `
    const create=Object.create;
    const obj=create.call(null,Object.prototype,undefined);
    Object.create=()=>7;
    let rejected=false;
    try { new create(null); } catch(e) { rejected=e instanceof TypeError; }
    const proof=create.name==="create" && create.length===2 && create.prototype===undefined &&
      rejected && obj instanceof Object && Object.create()===7 && !(create(null) instanceof Object);
  `],
  ["strict and sloppy writes through a read-only prototype", `
    const base=Object.create(null);
    Object.defineProperty(base,"x",{value:2});
    const child=Object.create(base);
    child.x=4;
    function assign(){"use strict";child.x=5;}
    let caught=false;try{assign();}catch(e){caught=e instanceof TypeError;}
    const proof=caught && child.x===2 && Object.keys(child).length===0 && !(child instanceof Object);
  `],
  ["invalid arguments and argument evaluation order", `
    let log="", caught=0;
    function note(n){log+=n;return n;}
    try{Object.create();}catch(e){if(e instanceof TypeError)caught++;}
    try{Object.create(note("p"),{x:{value:note("d")}},note("e"));}catch(e){if(e instanceof TypeError)caught++;}
    try{Object.create(null,null);}catch(e){if(e instanceof TypeError)caught++;}
    const proof=caught===3 && log==="pde";
  `],
  ["properties with no keys and invalid string index descriptors", `
    let caught=false;
    try{Object.create(null,"x");}catch(e){caught=e instanceof TypeError;}
    const proof=caught && Object.keys(Object.create(null,"")).length===0 &&
      Object.keys(Object.create(null,false)).length===0 && Object.keys(Object.create({},4)).length===0;
  `]
]) test("Object.create " + title, () => {
  expect(native(source)).toBe("true");
  const [done, after] = run(source);
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({ value: true });
});

test("created objects retain the chosen link without mutating earlier heaps", () => {
  const parent=ESObject({ a: ESNumber(2) });
  const [done, after]=run("const child=Object.create(parent), dict=Object.create(null);parent.a=3;child.b=5;", {parent});
  expect(done).toBe(Undefined);
  expect((after.value.scope.child as WithProperties).prototype).toBe(parent);
  expect((after.value.scope.dict as WithProperties).prototype).toBe(ESNull);
  expect(getProperties(parent,nodeInitialExecutionContext).a).toMatchObject({value:2});
  expect(getProperties(parent,after).a).toMatchObject({value:3});
  expect(getProperties(parent,after).b).toBeUndefined();
});

for(const source of [
  `const child=Object.create(null,flag?{x:{value:1}}:undefined);
   const inherited="x" in child;
   const proof=flag?inherited && child.x===1:!inherited && child.x===undefined;`,
  `const obj=Object.create({}, {x:{value:1,writable:flag,enumerable:flag}});
   obj.x=2;
   const inherited=obj.x===2;
   const proof=flag?inherited && Object.keys(obj).length===1:!inherited && Object.keys(obj).length===0;`,
  `const parent={key:1}, child=Object.create(flag ? parent : null);
   const inherited="key" in child; parent.key=4;
   const proof=flag ? inherited && child.key===4 : !inherited && child.key===undefined;`,
  `let child,caught=false;
   try{child=Object.create(flag?true:null);}catch(e){caught=e instanceof TypeError;}
   const inherited=caught;
   const proof=flag ? caught && child===undefined : !caught && !(child instanceof Object);`
])test("symbolic creation preserves both outcomes: "+source,()=>{
  expect([native(source,true),native(source,false)]).toEqual(["true","true"]);
  const [done,after]=run(source,{flag:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(resolveBoolean(after.value.scope.inherited as TESBoolean,[])).toBeUndefined();
  expect(after.value.scope.proof).toMatchObject({value:true});
});

for(const args of ["null,flag?{x:{get:function(){}}}:undefined","null,flag?opaque:undefined","null,flag?[]:undefined","flag?opaque:null","flag?[]:null","flag?Object.create.caller:null"]) {
  test("Object.create stops only the unsupported alternative "+args,()=>{
    const [done]=run("const child=Object.create("+args+");const proof=!(child instanceof Object);",
      {flag:ESBoolean(),opaque:ESObject(undefined,"unmodeled")});
    if(!isForkedCompletion(done))throw Error("expected guarded outcomes");
    expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
  });
}

test("descriptor map bounds are explicit and recover after recursive field getters",()=>{
  const keys=Array.from({length:8},(_,i)=>"k"+i+":{value:"+i+",writable:true,enumerable:true,configurable:true}").join(",");
  const [wide]=run("Object.create(null,{"+keys+",extra:{}})");
  expect(wide).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
  const [recursive]=run(`
    function desc(){}
    Object.defineProperty(desc,"value",{get:function(){return Object.create({}, {a:desc});}});
    Object.create({}, {a:desc});
  `);
  expect(recursive).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
  const [done,after]=run("const proof=Object.create(null,{"+keys+"}).k7===7;");
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
});

test("an abrupt later descriptor leaves no earlier target property in the persistent heap",()=>{
  const [done,after]=run(`
    let caught=false;
    try{Object.create({}, {delayed:{value:1},invalid:null});}catch(e){caught=e instanceof TypeError;}
  `);
  expect(done).toBe(Undefined);
  expect(after.value.scope.caught).toMatchObject({value:true});
  for(const entry of (after.value.heap || new Map()).values()){
    expect(entry.attributes && entry.attributes.has("delayed")).toBeFalsy();
  }
});

test("descriptor collection bounds independent conditional attribute combinations",()=>{
  const inputs: Record<string,Any>={};
  const keys=Array.from({length:5},(_,i)=>{
    inputs["a"+i]=ESBoolean();
    inputs["b"+i]=ESBoolean();
    return "k"+i+":{value:1,enumerable:a"+i+"?1:0,writable:b"+i+"?1:0}";
  }).join(",");
  const [done]=run("Object.create(null,{"+keys+"});",inputs);
  expect(isForkedCompletion(done)).toBe(true);
  if(isForkedCompletion(done)){
    expect(done.state).toBe("partial");
    let stopped=done.alternate[0];
    while(isForkedCompletion(stopped))stopped=stopped.alternate[0];
    expect(stopped).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
  }
});

for(const args of ["partial","inherited","null,partial","null,{x:partial}","null,{x:inherited}"]){
  test("opaque string lists cannot establish prototype or descriptor completeness for "+args,()=>{
    const partial=opaqueReference(ESObject());
    registerOpaqueStrings(partial,partial.properties);
    const inherited=Object.assign(ESObject(),{prototype:partial});
    const [done]=run("if(flag){Object.create("+args+");}const proof=true;",{flag:ESBoolean(),partial,inherited});
    if(!isForkedCompletion(done))throw Error("Expected a guarded embedding path");
    expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
    expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
  });
}

test("creation chain budgets do not erase an unrelated prototype choice",()=>{
  const cyclic=ESObject();
  cyclic.prototype=cyclic;
  const [done]=run("const o=Object.create(flag?cyclic:null); const proof=!(o instanceof Object);",
    {flag:ESBoolean(),cyclic});
  if(!isForkedCompletion(done))throw Error("Expected a bounded creation branch");
  expect(done.consequent[0]).toMatchObject({kind:"budget"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});
