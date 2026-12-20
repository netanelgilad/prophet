import { opaquePrototypeWrites } from "../src/execution-context/opaque-reference";
import { TExecutionContext } from "../src/execution-context/ExecutionContext";
import { createCommonJSLoader, effectContext, effectPaths, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { execFileSync } from "child_process";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { ESNumber } from "../src/types";
import { getObjectPrototype } from "../src/Object/prototype";
import { defineDataProperty, getProperties } from "../src/execution-context/Heap";
import { prototypeOf } from "../src/Object/prototype";
import { createOpaqueHostFunction, createStreamModule } from "../src/node/opaque";
import { createUtilModule } from "../src/node/util";
import { WithProperties } from "../src/types";
import { runFile } from "../src/cli/runtime";
import { assertPinnedNode, nodeModuleObservation, withModuleGraphFixture } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
const prelude='const S=require("stream"), inherits=require("util").inherits;function C(){}';

test("the pinned Stream and EventEmitter prototype levels expose only writable string data fields",()=>{
  const names=JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,["--no-global-search-paths","-e",`
    const p=require("node:stream").prototype, parent=Object.getPrototypeOf(p);
    if(parent!==require("node:events").prototype || Object.getPrototypeOf(parent)!==Object.prototype)throw Error("chain");
    const names=new Set();
    for(const link of [p,parent])for(const key of Object.getOwnPropertyNames(link)){
      if(!Object.getOwnPropertyDescriptor(link,key).writable)throw Error(key);
      names.add(key);
    }
    process.stdout.write(JSON.stringify([...names].sort()));
  `],{encoding:"utf8",timeout:10000,env:{NODE_OPTIONS:"",NODE_PATH:""}}));
  const stream=createStreamModule();
  expect(Array.from(opaquePrototypeWrites(stream.properties.prototype)!).sort()).toEqual(names);
});

for(const source of [
  'const p=C.prototype;const result=inherits(C,S);module.exports=result===undefined && C.super_===require("node:stream").Stream && C.prototype===p && p.constructor===C && Object.getPrototypeOf(p)===S.prototype && S.prototype.constructor===S;',
  'inherits(C,S.Stream);const p=C.prototype;p.pipe=1;p.emit=2;p.ordinary=3;module.exports=p.pipe===1&&p.emit===2&&p.ordinary===3;',
  'inherits(C,S);inherits(C,S);function D(){}inherits(D,C);module.exports=D.super_===C&&Object.getPrototypeOf(D.prototype)===C.prototype&&Object.getPrototypeOf(C.prototype)===S.prototype;',
  'inherits(C,S);function D(){}inherits(D,C);try{inherits(C,D);}catch(e){module.exports=e instanceof TypeError&&C.super_===D&&Object.getPrototypeOf(C.prototype)===S.prototype;}',
  'inherits(C,S);function D(){}inherits(C,D);module.exports=C.super_===D&&Object.getPrototypeOf(C.prototype)===D.prototype;'
])test("stream inheritance with no stream invocation "+source,()=>{
  withModuleGraphFixture({"entry.cjs":prelude+source},(_,directory)=>{
    expect(nodeModuleObservation(directory+"/entry.cjs")).toEqual({kind:"return",value:{type:"boolean",value:true}});
    const result=runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:100000},directory);
    if(result.status!=="evaluated")throw Error(result.diagnostic);
    expect(result.completion).toMatchObject({value:true});
    const events=effectPaths(result.current.value.effects)[0].events;
    expect(events.every(e=>e.call.operation==="util.inherits")).toBe(true);
    const [call,returned]=events;
    const start=effectContext(call,result.current),end=effectContext(returned,result.current);
    const [child,parent]=call.call.args as WithProperties[];
    expect(getProperties(child,start).super_).toBeUndefined();
    expect(getProperties(child,end).super_).toBe(parent);
    expect(prototypeOf(child.properties.prototype,start)===parent.properties.prototype).toBe(false);
    expect(prototypeOf(child.properties.prototype,end)===parent.properties.prototype).toBe(true);
  });
});

for(const op of [
  'S.prototype instanceof require("events")', '({}) instanceof require("node:events")',
  "inherits(C,S.Transform)", "inherits(S,C)", "C.prototype={};inherits(C,S)",
  "S.prototype=1", "S.prototype.constructor=1", "S.prototype.pipe=1", "S.prototype.x=1",
  "Object.getPrototypeOf(S.prototype)", "Object.keys(S.prototype)", "Object.getOwnPropertyDescriptor(S,'prototype')",
  "inherits(C,S);C.prototype.pipe", "inherits(C,S);C.prototype.on", "inherits(C,S);'x' in C.prototype",
  "inherits(C,S);C.prototype.__proto__=null", "inherits(C,S);S.call({})", "inherits(C,S);new S()"
])test("unmodeled stream paths stay separate "+op,()=>{
  withModuleGraphFixture({"entry.cjs":prelude+'if(Math.random()<0.5){'+op+';}else{inherits(C,S);module.exports=C.super_===S && Object.getPrototypeOf(C.prototype)===S.prototype;}'},(_,directory)=>{
    const result=runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:100000},directory);
    if(!isForkedCompletion(result.completion))throw Error("expected fork: "+result.diagnostic);
    const [stop,ctx]=result.completion.consequent;
    expect(stop).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    expect((result.completion.alternate[0] as any).value).toBe(true);
    const calls=effectPaths(ctx.value.effects,ctx.value.knowledge)[0].events.filter(e=>e.call.operation==="stream.Stream");
    expect(calls.map(e=>e.kind)).toEqual(op.includes("S.call")?["call"]:[]);
  });
});

test("copies and unrelated opaque functions cannot masquerade as a registered parent",()=>{
  const stream=createStreamModule();
  for(const parent of [Object.assign({},stream),Object.assign(createOpaqueHostFunction("stream.Stream"),{properties:stream.properties})]){
    const [done]=createCommonJSLoader({"/app/main.cjs":prelude+"inherits(C,S);"},
      {builtins:{stream:parent,util:createUtilModule()}}).load("/app/main.cjs",nodeInitialExecutionContext);
    expect(done).toMatchObject({kind:"unsupported",message:"util.inherits parent constructor"});
  }
});

test("live non-writable Object fields block unknown shadows but not a nearer writable Stream method",()=>{
  const source='"use strict";'+prelude+'inherits(C,S);C.prototype.pipe=2;let denied=false;'+
    'try{C.prototype.blocked=2;}catch(e){denied=e instanceof TypeError;}module.exports=denied&&C.prototype.pipe===2;';
  const native='require("stream");require("util");const script=Function('+JSON.stringify(source.replace("module.exports=","return "))+');'+
    'Object.defineProperty(Object.prototype,"blocked",{value:1});Object.defineProperty(Object.prototype,"pipe",{value:1});'+
    'process.stdout.write(String(script()));';
  expect(execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,["-e",native],
    {encoding:"utf8",timeout:10000,env:{NODE_OPTIONS:"",NODE_PATH:""}})).toBe("true");
  let initial:TExecutionContext=nodeInitialExecutionContext;
  for(const field of ["blocked","pipe"])initial=defineDataProperty(getObjectPrototype(),field,ESNumber(1),{
    writable:ESBoolean(false),enumerable:ESBoolean(false),configurable:ESBoolean(false)
  },initial);
  const [done]=createCommonJSLoader({"/app/main.cjs":source},
    {builtins:{stream:createStreamModule(),util:createUtilModule()}}).load("/app/main.cjs",initial);
  expect((done as any).value).toBe(true);
});

test("the selected native or guest parent determines both links, even after the join",()=>{
  withModuleGraphFixture({"entry.cjs":prelude+`
    function D(){}const flag=Math.random()<0.5;
    const parent=flag?S:D;
    inherits(C,parent);
    const p=Reflect.getPrototypeOf(C.prototype);
    module.exports=flag ? C.super_===S && p===S.prototype : C.super_===D && p===D.prototype;
  `},(_,directory)=>{
    const result=runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:100000},directory);
    if(result.status!=="evaluated")throw Error(result.diagnostic);
    expect((result.completion as any).value).toBe(true);
  });
});

test("a replaced public constructor field cannot forge the original instance prototype",()=>{
  withModuleGraphFixture({"entry.cjs":prelude+`
    const original=C.prototype;
    original.constructor=1;
    inherits(C,S);
    C.prototype={constructor:C};
    module.exports=Reflect.getPrototypeOf(original)===S.prototype &&
      Object.getPrototypeOf(C.prototype)===Object.prototype;
  `},(_,directory)=>{
    expect(nodeModuleObservation(directory+"/entry.cjs")).toEqual({kind:"return",value:{type:"boolean",value:true}});
    const result=runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:100000},directory);
    if(result.status!=="evaluated")throw Error(result.diagnostic);
    expect((result.completion as any).value).toBe(true);
  });
});
