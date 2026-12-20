import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { writeMapData } from "../src/execution-context/Heap";
import { WithProperties } from "../src/types";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { encodeGraph } from "../src/cli/graph";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { opaqueReference } from "../src/execution-context/opaque-reference";
import { ESObject } from "../src/Object";
import { registerSymbol } from "../src/Object/symbol-value";
import { ESNumber } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";
import { decodeGraph } from "./decode-cli-graph";

beforeAll(assertPinnedNode);

test("WeakMap empty construction, borrowed methods and live reference identity agree with Node",()=>{
  expect(compareModule(`
    const p=WeakMap.prototype,m=new WeakMap(null), n=new WeakMap(undefined);
    const key={toString:function(){ throw 0; }}, f=function(){}, list=[];
    const read=Object.getOwnPropertyDescriptor(p,"get");
    const result=p.set.call(m,key,f).set(f,list).set(list,m).set(m,undefined);
    const initial=m instanceof WeakMap && !(m instanceof Map) && Object.getPrototypeOf(m)===p &&
      read.value===m.get && p.has.call(m,m) && m.get(m)===undefined && result===m &&
      m.get(key)===f && m.get(f)===list && m.get(list)===m && !m.has({}) && !m.has([]);
    m.set(key,list);
    module.exports=initial && p.get.call(m,key)===list && !n.has(key) &&
      p.delete.call(m,key) && !m.delete(key) && !m.has(key) && m.get(key)===undefined;
  `).loaded).toMatchObject({value:true});
});

test("local and well-known symbols can be held weakly under pinned Node",()=>{
  expect(compareModule(`
    const m=new WeakMap(), a=Symbol("local"), b=Symbol("local");
    m.set(a,1).set(Symbol.iterator,2).set(Symbol.toStringTag,3);
    module.exports=!m.has(b) && m.get(a)===1 && m.delete(a) &&
      m.get(Symbol.iterator)===2 && m.get(Symbol.toStringTag)===3;
  `).loaded).toMatchObject({value:true});
});

test("non-key values and mismatched brands have different failure behavior",()=>{
  expect(compareModule(`
    const m=new WeakMap(),p=WeakMap.prototype;
    let n=0;
    try{m.set(1,++n);}catch(e){if(e instanceof TypeError)n++;}
    try{m.set();}catch(e){if(e instanceof TypeError)n++;}
    try{p.get.call(new Map(),0);}catch(e){if(e instanceof TypeError)n++;}
    try{Map.prototype.has.call(m,1);}catch(e){if(e instanceof TypeError)n++;}
    try{Object.getOwnPropertyDescriptor(Map.prototype,"size").get.call(m);}catch(e){if(e instanceof TypeError)n++;}
    module.exports=n===6 && !m.has(null) && !m.delete(true) && !m.has() && m.get("a")===undefined;
  `).loaded).toMatchObject({value:true});
});

test("old snapshots preserve weak associations separately from strong entries",()=>{
  const [,prior]=evaluateCode("const m=new WeakMap(),key={};m.set(key,m);", nodeInitialExecutionContext);
  const [,after]=evaluateCode("m.delete(key);const empty=!m.has(key);", prior);
  expect(after.value.scope.empty).toMatchObject({value:true});
  const [,replay]=evaluateCode("const proof=m.get(key)===m;", prior);
  expect(replay.value.scope.proof).toMatchObject({value:true});
  const {ctx,m,key}=decodeGraph(JSON.parse(JSON.stringify(encodeGraph({
    ctx:prior,m:prior.value.scope.m,key:prior.value.scope.key
  }))));
  const data=ctx.value.heap.get(m).mapData;
  expect(data.weak).toBe(true);
  expect(data.entries[0].key).toBe(key);
  expect(data.entries[0].value).toBe(m);
});

for(const body of [
  "m.set(flag?a:b,m);const proof=m.has(a)===flag && m.get(flag?a:b)===m;",
  "m.set(a,b);if(flag)m.delete(a);const proof=flag?!m.has(a):m.get(a)===b;",
  "let caught=false;try{m.set(flag?a:open,b);}catch(e){caught=e instanceof TypeError;}const proof=flag?m.get(a)===b && !caught:caught && !m.has(a);",
  "const n=new WeakMap();(flag?m:n).set(a,b);const proof=flag?m.get(a)===b && !n.has(a):!m.has(a) && n.get(a)===b;"
]) test("WeakMap preserves finite key and receiver alternatives "+body,()=>{
  const [,ctx]=evaluateCode("const m=new WeakMap(),a={},b={};"+body,
    setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),open:ESNumber()}));
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

for(const op of ["m.size","m.keys()", "m[Symbol.iterator]", "m.set=0", "WeakMap.prototype.get=1",
  "new WeakMap([])", "m.get(unknown)", "m.has(sym)", "m.set(sym,1)", "m.delete(sym)",
  "WeakMap.prototype.get.call(opaque,a)", "new WeakRef(a)", "m.set(Symbol.for('x'),1)"
]) test("WeakMap preserves the supported sibling beside "+op,()=>{
  const sym={type:"symbol"};
  registerSymbol(sym,"external");
  const [done]=evaluateCode(`
    const m=new WeakMap(),a={};m.set(a,m);
    if(flag){${op};}
    const proof=m.get(a)===m;
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),unknown:{},opaque:opaqueReference(ESObject()),sym}));
  if(!isForkedCompletion(done))throw Error("Expected an explicit boundary");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

for (const name of ["Map","WeakMap"]) {
  test(name+" rejects inconsistent storage before lookup or mutation",()=>{
    const [,before]=evaluateCode("const m=new "+name+"(), key={};",nodeInitialExecutionContext);
    const {m,key}=before.value.scope;
    const entries=[{key,value:ESNumber(2)}];
    const stale=writeMapData(m as WithProperties,name==="Map"
      ? {kind:"entries",entries,weak:true} : {kind:"entries",entries},before);
    const operations=["m.get(key)","m.has(key)","m.delete(key)","m.set(key,1)"];
    if(name==="Map")operations.push("m.size","m.entries()");
    for(const op of operations){
      const [done]=evaluateCode(op+";",stale);
      expect((done as {kind?:string}).kind).toBe("unsupported");
    }
  });
}
