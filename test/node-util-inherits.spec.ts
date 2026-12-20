import { createHash } from "crypto";
import { readFileSync } from "fs";
import { join } from "path";
import { evaluateCode, createCommonJSLoader, effectContext, effectPaths, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ExecutionContext } from "../src/execution-context/ExecutionContext";
import { dataAttributes, getProperties } from "../src/execution-context/Heap";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { ESObject } from "../src/Object";
import { prototypeOf } from "../src/Object/prototype";
import { resolveBoolean } from "../src/symbolic";
import { createUtilModule } from "../src/node/util";
import { Any, TESBoolean, WithProperties } from "../src/types";
import { assertPinnedNode, nodeModuleObservation, withModuleGraphFixture } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
const prelude = 'const inherits=require("node:util").inherits;';
function load(source: string, inputs: Record<string, Any> = {}) {
  const initial = ExecutionContext({
    ...nodeInitialExecutionContext.value,
    global: ESObject({ ...nodeInitialExecutionContext.value.global.properties, ...inputs })
  });
  return createCommonJSLoader({ "/app/main.cjs": prelude + source }, { builtins: { util: createUtilModule() } })
    .load("/app/main.cjs", initial);
}

function compare(source: string) {
  withModuleGraphFixture({ "entry.cjs": prelude + source }, (_, dir) => {
    expect(nodeModuleObservation(join(dir, "entry.cjs"))).toEqual({ kind: "return", value: { type: "boolean", value: true } });
  });
  const result = load(source);
  expect(result[0]).toMatchObject({ value: true });
  return result[1];
}

test("unchanged nested inherits 2.0.4 selects util.inherits and chains through Error", () => {
  const root = "node_modules/http-errors/node_modules/inherits/";
  const hashes: Record<string, string> = {
    "package.json": "be645800bc94fd8de29c8ae91690549b316cc437100108aeea7b2f347693cc80",
    "inherits.js": "bb380f32bef5feb18678f0f45f88073fed5d7a0069a309132cb2080cd553d5c7",
    "inherits_browser.js": "ad322a7b1dec60f3d2ebda2091816469efb55b567d241cf3cf0fa4c5a4afe500"
  };
  const sources: Record<string, string> = {
    "node_modules/http-errors/consumer.js": `
    const inherits=require("inherits");
    function Base(){}
    function Child(){}
    inherits(Base,Error);
    inherits(Child,Base);
    Child.prototype.status=404;
    const error=new Child();
    module.exports=inherits===require("node:util").inherits && Base.super_===Error &&
      Child.super_===Base && error instanceof Error && error instanceof Base &&
      error instanceof Child && error.constructor===Child && error.status===404 &&
      error.name==="Error" && error.message==="" && error.toString()==="Error";
  `};
  for (const name of Object.keys(hashes)) {
    const source = readFileSync(root + name, "utf8");
    expect(createHash("sha256").update(source).digest("hex")).toBe(hashes[name]);
    sources[root + name] = source;
  }
  withModuleGraphFixture(sources, (files, dir) => {
    const entry = join(dir, "node_modules/http-errors/consumer.js");
    expect(nodeModuleObservation(entry)).toEqual({ kind: "return", value: { type: "boolean", value: true } });
    const [done, ctx] = createCommonJSLoader(files, { builtins: { util: createUtilModule() } }).load(entry, nodeInitialExecutionContext);
    expect(done).toMatchObject({ value: true });
    expect(effectPaths(ctx.value.effects)[0].events.map(e => e.call.operation))
      .toEqual(["util.inherits", "util.inherits", "util.inherits", "util.inherits"]);
  });
});

test("an existing instance observes a new link without changing constructor or static inheritance", () => {
  const ctx = compare(`
    function Parent(){} function Child(){}
    Parent.staticOnly=3;
    const proto=Child.prototype, before=new Child();
    proto.own=4;
    const value=inherits.call(null,Child,Parent);
    Parent.prototype.read=function(){return this.own;};
    const after=new Child();
    module.exports=inherits.name==="inherits" && inherits.length===2 && value===undefined &&
      proto===Child.prototype && before.constructor===Child && before.read()===4 &&
      after instanceof Parent && before instanceof Parent && Child.super_===Parent &&
      Child.staticOnly===undefined && !(Child instanceof Parent);
  `);
  const [call, returned] = effectPaths(ctx.value.effects)[0].events;
  expect([call.kind, returned.kind]).toEqual(["call", "return"]);
  const start = effectContext(call, ctx), end = effectContext(returned, ctx);
  const [child, parent] = call.call.args as WithProperties[];
  const proto = getProperties(child, start).prototype;
  expect(getProperties(child, start).super_).toBeUndefined();
  expect(getProperties(child, end).super_).toBe(parent);
  expect(dataAttributes(child, end)!.get("super_")).toMatchObject({
    writable: { value: true }, configurable: { value: true }, enumerable: { value: false }
  });
  expect(prototypeOf(proto, start)).not.toBe(getProperties(parent, start).prototype);
  expect(prototypeOf(proto, end)).toBe(getProperties(parent, end).prototype);
});

for (const source of [
  `function C(){}function A(){}function B(){}
   inherits(C,A);const old=new C();inherits(C,B);C.super_=A;
   module.exports=old instanceof B && !(old instanceof A) && C.super_===A;`,
  `function A(){}function B(){} inherits(A,B);
   try{inherits(B,A);}catch(e){module.exports=e instanceof TypeError && B.super_===A &&
      A.super_===B && new A() instanceof B && !(new B() instanceof A);}`,
  `function A(){}function B(){}
   A.prototype[0]=3;B.prototype.length=2;inherits(B,A);
   const list=Array.prototype.slice.call(B.prototype);
   module.exports=list.length===2 && list[0]===3 && !(1 in list) && 0 in new B();`,
  `function A(){} let n=0;
   try{inherits(null,null);}catch(e){if(e.code==="ERR_INVALID_ARG_TYPE"&&e instanceof TypeError)n++;}
   try{inherits(A);}catch(e){if(e.code==="ERR_INVALID_ARG_TYPE"&&e instanceof TypeError)n++;}
   try{inherits(A,()=>{});}catch(e){if(e.code==="ERR_INVALID_ARG_TYPE"&&e instanceof TypeError)n++;}
   module.exports=n===3 && !("super_" in A);`
]) test(source, () => { compare(source); });

for (const [title, source] of [
  ["conditional parent choices preserve both identity and unknown membership", `
    function A(){}function B(){}function C(){}
    const old=new C();
    inherits(C,flag?A:B);
    C.prototype.extra=1;
    const observed=old instanceof A;
    const proof=old.extra===1 && (flag?observed && C.super_===A && !(old instanceof B):
      !observed && C.super_===B && old instanceof B);
  `],
  ["conditional cycle writes super_ before either failure or success", `
    function A(){}function B(){}
    if(flag)inherits(B,A);
    let observed=false;
    try{inherits(A,B);}catch(e){observed=e instanceof TypeError;}
    const proof=A.super_===B && (flag?observed && !(new A() instanceof B) && new B() instanceof A:
      !observed && new A() instanceof B && !("super_" in B));
  `]
]) test(title, () => {
  for (const flag of [false, true]) compare("const flag=" + flag + ";" + source + "module.exports=proof;");
  const [done, ctx] = load(source + "module.exports={proof,observed};", { flag: ESBoolean() });
  const props = getProperties(done as WithProperties, ctx);
  expect(props.proof).toMatchObject({ value: true });
  expect(resolveBoolean(props.observed as TESBoolean)).toBeUndefined();
});

test("an unmodeled parent preserves its supported sibling with no fabricated return", () => {
  const [done] = load(`
    function A(){}function B(){}
    inherits(A,flag?Array:B);
    module.exports=new A() instanceof B;
  `, { flag: ESBoolean() });
  if (!isForkedCompletion(done)) throw Error("expected guarded result");
  expect(done.consequent[0]).toMatchObject({ kind: "unsupported" });
  expect(effectPaths(done.consequent[1].value.effects)[0].events.map(e => e.kind)).toEqual(["call"]);
  expect(done.alternate[0]).toMatchObject({ value: true });
});

for (const setup of ["A.prototype={};", "B.prototype={};",
  'Object.defineProperty(A,"super_",{get:function(){throw 1;}});']) test("unmodeled target " + setup, () => {
    const [done] = load("function A(){}function B(){}" + setup + "inherits(A,B);");
    expect(done).toMatchObject({ kind: "unsupported" });
  });

for (const command of ["new inherits(A,B);", "inherits(A,B);Object.setPrototypeOf(A.prototype,{});"]) test("guarded operation " + command, () => {
  const [done] = load("function A(){}function B(){}" + command);
  expect(done).toMatchObject({ kind: "unsupported" });
});

test("embedding hooks on a prototype or host metadata on a function stop before a guessed link", () => {
  const { A, B } = evaluateCode("function A(){}function B(){}", nodeInitialExecutionContext)[1].value.scope;
  Object.assign(A, { ownPropertyModel: "host-data" });
  Object.assign((B as WithProperties).properties.prototype, { prototype: ESObject() });
  for (const target of [A, B]) {
    const [done] = load("function P(){}inherits(target,P);", { target });
    expect(done).toMatchObject({ kind: "unsupported" });
  }
});

test("linking preserves the existing unsupported prototype enumeration boundary", () => {
  const [done] = load("function A(){}function B(){}inherits(A,B);Object.keys(A.prototype);");
  expect(done).toMatchObject({kind:"unsupported",message:expect.stringContaining("Own property enumeration")});
});

test("an unclassified first input cannot prove which argument validation failed", () => {
  const [done] = load("try{inherits(target,null);}catch(e){module.exports=e.message;}", { target: {} });
  expect(done).toMatchObject({ kind: "unsupported" });
});

test("Error instances can adopt the original interpreted prototype after util.inherits",()=>{
  compare(`
    function HttpError(){}
    function ClientError(){}
    inherits(HttpError,Error);
    inherits(ClientError,HttpError);
    ClientError.prototype.status=415;
    const err=new Error("bad"), alias=err;
    const parent=ClientError.prototype;
    parent.constructor=null;
    Object.setPrototypeOf(err,parent);
    module.exports=Object.getPrototypeOf(alias)===parent && alias.status===415 &&
      err instanceof ClientError && err instanceof HttpError && err instanceof Error &&
      err.message==="bad";
  `);
});

test("a conditional Error reparenting preserves the original error branch",()=>{
  const source=`
    function A(){}
    inherits(A,Error);
    const err=new Error("message");
    if(flag)Object.setPrototypeOf(err,A.prototype);
    module.exports=err instanceof Error && (flag ? err instanceof A : !(err instanceof A));
  `;
  for(const flag of [true,false])compare("const flag="+flag+";"+source);
  expect(load(source,{flag:ESBoolean()})[0]).toMatchObject({value:true});
});

test("an incomplete prototype input stops only the affected Error branch", () => {
  let reads = 0;
  const properties = Object.defineProperty({}, "constructor", {
    get() { reads++; return undefined; }
  });
  for (const input of [{type:"object", ownPropertyModel:"unmodeled"} as Any, ESObject(properties, "unmodeled")]) {
    const [done] = load("const e=Error();if(flag)Object.setPrototypeOf(e,input);module.exports=true;", {
      flag: ESBoolean(), input
    });
    if (!isForkedCompletion(done)) throw Error("Expected a guarded branch");
    expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
    expect(done.alternate[0]).toMatchObject({value:true});
  }
  expect(reads).toBe(0);
});
