import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { encodeGraph } from "../src/cli/graph";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESObject } from "../src/Object";
import { opaqueReference } from "../src/execution-context/opaque-reference";
import { ESNumber } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";
import { decodeGraph } from "./decode-cli-graph";

beforeAll(assertPinnedNode);

test("Map entry identity, overwrites, absent values and SameValueZero agree with Node", () => {
  expect(compareModule(`
    const m=new Map(), other=new Map(), key={toString:function(){throw 1;}}, alias=key;
    const sym=Symbol('x'), f=function(){}, a=[], size=Object.getOwnPropertyDescriptor(Map.prototype,'size').get;
    const chained=m.set(key,a).set(sym,key).set(f,m).set(a,sym).set(0/0,1).set(-0,2).set().set('0',3);
    const first=chained===m && size.call(m)===8 && m.has() && m.get()===undefined &&
      m.get(alias)===a && m.get(sym)===key && !m.has(Symbol('x')) && m.get(f)===m &&
      m.get(a)===sym && !m.has([]) && !m.has({}) && m.get(0/0)===1 && m.get(+0)===2 && m.get('0')===3;
    m.set(0,4).set(0/0,5);
    module.exports=first && m.size===8 && m.get(-0)===4 && m.get(0/0)===5 &&
      m.delete(alias) && !m.delete(alias) && !m.has(key) && m.get(key)===undefined &&
      m.size===7 && other.size===0 && other.get(key)===undefined;
  `).loaded).toMatchObject({value:true});
});

test("Map methods validate receivers after argument evaluation", () => {
  expect(compareModule(`
    const p=Map.prototype, m=new Map();let n=0;
    try{ p.set.call({},++n,++n); }catch(e){ if(e instanceof TypeError)n++; }
    try{ p.has.call(new Set()); }catch(e){ if(e instanceof TypeError)n++; }
    try{ p.get.call(null); }catch(e){ if(e instanceof TypeError)n++; }
    try{ p.delete(1); }catch(e){ if(e instanceof TypeError)n++; }
    try{ p.set.call([],1,2); }catch(e){ if(e instanceof TypeError)n++; }
    try{ p.has.call(Symbol()); }catch(e){ if(e instanceof TypeError)n++; }
    try{ p.get.call(function(){}); }catch(e){ if(e instanceof TypeError)n++; }
    module.exports=n===9 && p.set.length===2 && p.delete.name==='delete' &&
      p.set.call(m,1,2)===m && p.get.call(m,1)===2 && p.has.call(m,1) && p.delete.call(m,1);
  `).loaded).toMatchObject({value:true});
});

test("Map writes preserve snapshots and graph aliases including self-references", () => {
  const [, prior]=evaluateCode("const m=new Map(), alias=m; m.set(-0,m);",nodeInitialExecutionContext);
  const [, after]=evaluateCode("alias.delete(0);m.set('k',1);const changed=alias.get('k')===1;",prior);
  expect(after.value.scope.changed).toMatchObject({value:true});
  const [, replay]=evaluateCode("const proof=m.size===1 && m.get(0)===alias && !m.has('k');",prior);
  expect(replay.value.scope.proof).toMatchObject({value:true});
  const roots=decodeGraph(JSON.parse(JSON.stringify(encodeGraph({prior,after,m:prior.value.scope.m}))));
  const [first]=roots.prior.value.heap.get(roots.m).mapData.entries;
  expect(first.value).toBe(roots.m);
  expect(first.key.value).toBe(0);
  expect(roots.after.value.heap.get(roots.m).mapData.entries[0].key.value).toBe("k");
});

for (const source of [
  "if(flag)alias.set('x',3);const proof=flag ? m.size===1 && m.get('x')===3 : !m.has('x') && m.size===0;",
  "m.set(flag?'a':'b',1);const proof=m.has('a')===flag && m.size===1 && m.get(flag?'a':'b')===1;",
  "m.set(flag,1);m.set(true,2);const proof=m.get(true)===2 && (flag ? m.size===1 : m.size===2 && m.get(false)===1);",
  "m.set(1,2);if(flag)m.delete(1);m.set(2,3);const proof=m.has(2) && (flag?m.size===1:m.size===2);",
  "const n=new Map();(flag?m:n).set(m,4);const proof=flag?m.get(m)===4 && !n.has(m):!m.has(m) && n.get(m)===4;"
]) test("Map entries remain correlated across a join "+source,()=>{
  const [,ctx]=evaluateCode("const m=new Map(),alias=m;"+source,
    setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

for(const op of ["m.set(1,2).entries()", "m.set(1,2)[Symbol.iterator]()", "m.set(1,2).keys()",
  "m.set(1,2).values()", "m.get=2", "Map.prototype.set=2", "m.set(open,1)", "m.get(unknown)",
  "Map.prototype.delete.call(opaque,0)", "m.set(1,2);it.next()"
]) test("unmodeled Map operation retains its sibling "+op,()=>{
  const [done]=evaluateCode(`
    const m=new Map(), it=m.entries();let ok=false;
    if(flag){${op};}else ok=m.size===0 && m.set(1,2).delete(1) && m.size===0 && m.keys()!==it;
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),open:ESNumber(),unknown:{},opaque:opaqueReference(ESObject())}));
  if(!isForkedCompletion(done)) throw Error("Expected a guarded completion");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.ok).toMatchObject({value:true});
});

test("Map limits count distinct keys and preserve the last supported snapshot",()=>{
  const [done]=evaluateCode(`
    const m=new Map();
    for(let i=0;i<256;i++)m.set(i,i);
    m.set(0,300);
    let proof=false;
    if(flag)m.set(256,0);
    else proof=m.size===256 && m.get(0)===300 && m.delete(255) && m.set(256,0).size===256;
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  if(!isForkedCompletion(done)) throw Error("Expected an entry limit");
  expect(done.consequent[0]).toMatchObject({kind:"budget"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("iteration over a joined Map stops only where entries exist",()=>{
  const [done]=evaluateCode(`
    const m=new Map();
    if(flag)m.set("k",m);
    const it=m.values();
    const proof=m.size===0 && it!==m.entries();
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  if(!isForkedCompletion(done)) throw Error("Expected a guarded completion");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});
