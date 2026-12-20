import { execFileSync } from "child_process";
import { createCommonJSLoader, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { runFile } from "../src/cli/runtime";
import { defineDataProperty, getProperties, writeProperty } from "../src/execution-context/Heap";
import { createHTTPModel } from "../src/node/http";
import { isRequestExtension } from "../src/node/request-properties";
import { getObjectPrototype } from "../src/Object/prototype";
import { ESString } from "../src/string/String";
import { ESNumber, WithProperties } from "../src/types";
import { assertPinnedNode, nodeModuleObservation, withModuleGraphFixture } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
const prelude = 'const h=require("http"),I=h.IncomingMessage,p=I.prototype,r=Object.create(p);';

function pinned(source: string) {
  return execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath, ["--no-global-search-paths", "-e",source],
    {encoding:"utf8",timeout:10000,env:{NODE_OPTIONS:"",NODE_PATH:""}});
}

test("only certified extension keys may miss across the native IncomingMessage chain", () => {
  const names: string[] = JSON.parse(pinned(prelude + `
    const S=require("stream"), E=require("events"), keys=new Set();
    let link=p, ctor=I;
    for(const expected of [I,S.Readable,S,E]){
      if(ctor!==expected || link!==expected.prototype || Object.hasOwn(ctor,Symbol.hasInstance))throw Error("chain");
      for(const key of Object.getOwnPropertyNames(link))keys.add(key);
      ctor=Object.getPrototypeOf(ctor);link=Object.getPrototypeOf(link);
    }
    if(ctor!==Function.prototype || link!==Object.prototype ||
      !Object.getOwnPropertyDescriptor(p,"constructor").writable ||
      !Object.getOwnPropertyDescriptor(p,"headers").get ||
      !Object.getOwnPropertyDescriptor(p,"signal").get)throw Error("descriptor");
    process.stdout.write(JSON.stringify([...keys]));
  `));
  expect(names.filter(isRequestExtension)).toEqual([]);
});

for(const expression of [
  'typeof I==="function"&&I===require("node:http").IncomingMessage&&r.constructor===I&&Object.getPrototypeOf(r)===p&&r instanceof I&&!({} instanceof I)',
  '!("label" in r)&&r.label===undefined&&r._parsedUrl===undefined&&("constructor" in r)',
  '(r.label=3)===3&&r.label===3&&Object.getOwnPropertyDescriptor(r,"label").writable&&p.label===undefined',
  '(r.constructor=2)===2&&p.constructor===I&&r.constructor===2'
])test("native and modeled request prototype "+expression,()=>{
  withModuleGraphFixture({"entry.cjs":prelude+"module.exports="+expression+";"},(_,directory)=>{
    expect(nodeModuleObservation(directory+"/entry.cjs")).toEqual({kind:"return",value:{type:"boolean",value:true}});
    const result=runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:100000},directory);
    if(result.status!=="evaluated")throw Error(result.diagnostic);
    expect((result.completion as any).value).toBe(true);
  });
});

test("the request event exposes the same constructor and prototype without losing modeled fields",()=>{
  const model=createHTTPModel();
  expect(model.module.properties.IncomingMessage===createHTTPModel().module.properties.IncomingMessage).toBe(false);
  const source=prelude+`
    const s=h.createServer(function(req,res){
      req.proof=req instanceof I&&req.constructor===I&&Object.getPrototypeOf(req)===p&&
        req.headers.host==="test"&&req.url==="/"&&req.method==="GET"&&!("label" in req)&&req._parsedUrl===undefined;
      res.end("ok");
    });
    s.listen(0,"127.0.0.1");module.exports=s;
  `;
  const [server,loaded]=createCommonJSLoader({"/app/main.cjs":source},
    {builtins:{http:model.module}}).load("/app/main.cjs",nodeInitialExecutionContext);
  const [,ready]=model.completeListen(server,loaded);
  const {request,result}=model.deliverRequest(server,{method:ESString("GET"),url:ESString("/"),headers:{host:"test"}},ready);
  expect((result[0] as any).type).toBe("undefined");
  expect((getProperties(request,result[1]).proof as any).value).toBe(true);
});

test("verified misses still observe non-writable data on live Object.prototype",()=>{
  const source='"use strict";'+prelude+'let denied=false;try{r.label=3;}catch(e){denied=e instanceof TypeError;}'+
    'module.exports=denied&&r.label===1&&("label" in r)&&Object.getOwnPropertyDescriptor(r,"label")===undefined;';
  expect(pinned('require("http");const run=Function('+JSON.stringify(source.replace("module.exports=","return "))+');'+
    'Object.defineProperty(Object.prototype,"label",{value:1});process.stdout.write(String(run()));')).toBe("true");
  const initial=defineDataProperty(getObjectPrototype(),"label",ESNumber(1),{
    writable:ESBoolean(false),enumerable:ESBoolean(false),configurable:ESBoolean(false)
  },nodeInitialExecutionContext);
  const [done]=createCommonJSLoader({"/app/main.cjs":source},
    {builtins:{http:createHTTPModel().module}}).load("/app/main.cjs",initial);
  expect((done as any).value).toBe(true);
});

test("a joined request extension falls back to its inherited value only on the absent branch",()=>{
  withModuleGraphFixture({"entry.cjs":prelude+`
    const choose=Math.random()<0.5;
    if(choose)r.tag=2;
    module.exports=choose ? ("tag" in r)&&r.tag===2 : !("tag" in r)&&r.tag===undefined;
  `},(_,directory)=>{
    const result=runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:100000},directory);
    if(result.status!=="evaluated")throw Error(result.diagnostic);
    expect((result.completion as any).value).toBe(true);
  });
});

test("a changed embedding invalidates the protected miss before get, has or set",()=>{
  const module=createHTTPModel().module;
  const ctor=module.properties.IncomingMessage as WithProperties;
  const parent=ctor.properties.prototype as WithProperties;
  const changed=writeProperty(parent,"other",ESNumber(1),nodeInitialExecutionContext);
  for(const op of ["r.tag",'"tag" in r',"r.tag=1"]){
    const [done]=createCommonJSLoader({"/app/main.cjs":prelude+op+";"},
      {builtins:{http:module}}).load("/app/main.cjs",changed);
    expect((done as any).kind).toBe("unsupported");
  }
});

for(const operation of [
  "I()", "new I()", "I.call({})", "I.prototype=1", "h.IncomingMessage=1", "p.constructor=1",
  "p.label=1", "Object.getPrototypeOf(p)", "Object.keys(p)", 'Object.getOwnPropertyDescriptor(p,"headers")',
  "r.headers", "r.headers=1", "r.signal=1", "r.connection=1", "r.destroyed=1", "r.readable",
  "r.on", "r.pipe=1", "p instanceof I", "r instanceof Object",
  "Object.getPrototypeOf(I)", "p.__proto__", "I[Symbol.hasInstance]=1", "r._events", "r.__proto__=null", '"signal" in r', "r[1]=2", "r instanceof require('stream')"
])test("unmodeled incoming operation keeps a completed sibling: "+operation,()=>{
  withModuleGraphFixture({"entry.cjs":prelude+'if(Math.random()<0.5){'+operation+';}else{r.label=1;module.exports=r.label===1&&r instanceof I;}'},(_,directory)=>{
    const result=runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:100000},directory);
    if(!isForkedCompletion(result.completion))throw Error("expected fork: "+result.diagnostic);
    expect(result.completion.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    expect((result.completion.alternate[0] as any).value).toBe(true);
  });
});

for (const directive of ["", '"use strict";']) test("changed constructor descriptors invalidate inherited write permission " + directive, () => {
  const source = directive + prelude;
  const native = pinned(source + `
    Object.defineProperty(p, "constructor", {
      value: I, writable: false, configurable: false, enumerable: false
    });
    let caught = false, mark = 0;
    try { r.constructor = ++mark; } catch (e) { caught = e instanceof TypeError; }
    process.stdout.write(JSON.stringify([caught, mark, r.constructor === I, Object.hasOwn(r, "constructor")]));
  `);
  expect(JSON.parse(native)).toEqual([!!directive, 1, true, false]);

  const http = createHTTPModel().module;
  const ctor = http.properties.IncomingMessage as WithProperties;
  const parent = ctor.properties.prototype as WithProperties;
  const changed = defineDataProperty(parent, "constructor", ctor, {
    writable: ESBoolean(false), configurable: ESBoolean(false), enumerable: ESBoolean(false)
  }, nodeInitialExecutionContext);
  const [done] = createCommonJSLoader({"/app/main.cjs": source + `
    let mark = 0;
    if (Math.random() < 0.5) {
      try { r.constructor = ++mark; } catch (e) { mark = 2; }
    } else module.exports = r.constructor === I && mark === 0;
  `}, {builtins:{http}}).load("/app/main.cjs", changed);
  if (!isForkedCompletion(done)) throw Error("Expected a stopped write and an unchanged sibling");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported", message:"Modified opaque prototype chain"});
  expect(done.consequent[1].value.scope.mark).toMatchObject({value:1});
  expect(done.alternate[0]).toMatchObject({value:true});
});
