import { createHash } from "crypto";
import { readFileSync } from "fs";
import { join } from "path";
import { runFile } from "../src/cli/runtime";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { resolveBoolean } from "../src/symbolic";
import { Any, TESBoolean, Undefined } from "../src/types";
import { assertPinnedNode, compareModule, nodeModuleObservation, withModuleGraphFixture } from "./commonjs/oracle";
import { opaqueReference } from "../src/execution-context/opaque-reference";
import { ESObject } from "../src/Object";

beforeAll(assertPinnedNode);


function run(source:string, inputs:Record<string, Any>={}) {
  return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext, inputs));
}

const descriptor='Object.getOwnPropertyDescriptor(Object.prototype,"__proto__")';
for(const [name,source] of [
  ["stable, non-enumerable accessor pair and fresh descriptor objects",`
    const a=${descriptor},b=${descriptor};
    const get=a.get,set=a.set;
    a.get=0;
    module.exports=a!==b && b.get===get && b.set===set && get!==set && !b.enumerable && b.configurable && !Object.prototype.propertyIsEnumerable("__proto__") &&
      !("value" in b) && !("writable" in b) && get.name==="get __proto__" && set.name==="set __proto__" &&
      get.length===0 && set.length===1 && get.prototype===undefined && Object.prototype.hasOwnProperty("__proto__") &&
      "__proto__" in [] && !({}).hasOwnProperty("__proto__");
  `],
  ["original receiver, shadows and persistent links",`
    const p={},o=Object.create(p),get=${descriptor}.get;
    function f(){}
    const before=o.__proto__===p && f.__proto__===Function.prototype;
    const shadow={["__proto__"]:5};
    const child=Object.create(shadow);
    const a=[];
    module.exports=before && child.__proto__===5 && get.call(child)===shadow && get.call(shadow)===Object.prototype &&
      a.__proto__===Array.prototype && Array.prototype.__proto__===Object.prototype &&
      Object.prototype.__proto__===null && get.call(Object.create(null))===null &&
      Object.create(null).__proto__===undefined && get.call(1)===Number.prototype &&
      get.call("a")===String.prototype && get.call(false)===Boolean.prototype;
  `],
  ["nullish receivers and new throw TypeError",`
    const get=${descriptor}.get;
    let n=0;
    try{get.call(null);}catch(e){if(e instanceof TypeError)n++;}
    try{get();}catch(e){if(e instanceof TypeError)n++;}
    try{new get();}catch(e){if(e instanceof TypeError)n++;}
    module.exports=n===3;
  `]
]) test("legacy prototype getter "+name,()=>{
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

test("joined internal links stay correlated with borrowed and inherited reads",()=>{
  const source=`
    const get=${descriptor}.get;
    function a(){} function b(){} function o(){}
    Object.setPrototypeOf(o,flag?a:b);
    const uncertain=o.__proto__===a;
    const proof=flag?uncertain && get.call(o)===a:!uncertain && get.call(o)===b;
  `;
  for(const flag of [true,false])expect(compareModule("const flag="+flag+";"+source+"module.exports=proof;").loaded).toMatchObject({value:true});
  const [done,after]=run(source,{flag:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
  expect(resolveBoolean(after.value.scope.uncertain as TESBoolean,[])).toBeUndefined();
});

for(const code of [
  "(1).__proto__", "d.set.call(o,{})","o.__proto__={}","d.get.length=8","d.set.call=1","delete Object.prototype.__proto__",
  "d.get.call(opaque)","opaque.__proto__","d.get.call(unknown)","d.get.call(partial)"
])test("unsupported legacy operation keeps its completed sibling "+code,()=>{
  const [done]=run(`
    const d=${descriptor},o={};
    let trace="";
    try{if(flag){trace+="a";${code};}else if(d.get.call(o)===Object.prototype)trace+="b";}catch(e){trace+="c";}
  `,{flag:ESBoolean(),opaque:opaqueReference(ESObject()),unknown:{},partial:ESObject(undefined,"unmodeled")});
  if(!isForkedCompletion(done))throw Error("Expected guarded operation");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.consequent[1].value.scope.trace).toMatchObject({value:"a"});
  expect(done.alternate[1].value.scope.trace).toMatchObject({value:"b"});
});

test("unchanged dunder-proto/get 1.0.1 binds the legacy getter",()=>{
  const sources:Record<string,string>={
    "entry.cjs":'const get=require("dunder-proto/get");module.exports=get([])===Array.prototype && get(Object.create(null))===null;'
  };
  const pinned:Record<string,string>={
    "call-bind-apply-helpers/actualApply.js":"1cbe921bb00b03294815ff0ece4212f276870466961773ce238802bc71474540",
    "call-bind-apply-helpers/functionApply.js":"6170e997fbe03c6f8ff48946ada7d54c7aadc01531509af81f0edfdb7be00e27",
    "call-bind-apply-helpers/functionCall.js":"22d50c812748973250e9aa1994882a880c6e3bfc90d45e41f609cab97beee3fe",
    "call-bind-apply-helpers/index.js":"6a7ff51e964c2f1e24e3f3a90f41895bec230f07c3001eb29f45741ff99d7a83",
    "call-bind-apply-helpers/package.json":"59639b628c6846f674857c6a613fd47e2e4d2a24036cdf0f7a62ac634f4c8a5f",
    "call-bind-apply-helpers/reflectApply.js":"e3ee45fb4c54bdb5f76ad4ef42780da004412ddb6d668993de4b9014efe246ff",
    "dunder-proto/get.js":"9671388b2fa2cbce2f4b8645cc1dedae2f182113a78c93dd142d987c2517dacf",
    "dunder-proto/package.json":"24df71008e4225c858f389dd2728b76cf66b752256d42a38ed7930aacae7fe2b",
    "es-errors/package.json":"1a0a0bcccc76b915cb64073317312840cf6363e9144b96f406d0059774dd5278",
    "es-errors/type.js":"c71b2f41c15edb3824f50dd24df900495c8caaba5b6e9a80851b82bb2309827b",
    "function-bind/implementation.js":"5c52eb40601e0716dafff9759cf28d8d4af3e2fc2e2c96384f43dbfd0f7370b5",
    "function-bind/index.js":"12fa1b92429db25599f6fe118cbbb877f7f62b83cb9bfe2fc896b2d6a8110647",
    "function-bind/package.json":"edb1c4faf4148e6e3d74ed8dbac1a1dc359a647ff4207aad4851396dc7a3559a",
    "gopd/gOPD.js":"48a04dcb3fb5cccb6c8541a3a8227b8d9f881ea3ffef3177ac4bb0338556b839",
    "gopd/index.js":"8f8092ee3aaa2932a71e9f264a9b273dc33f7c52f4cdb0815956fccf80230d8c",
    "gopd/package.json":"33ace32dc861f6da9d1fd9d0a44c66e8c6ff3b13358d070683c1c2978ff5f19f",
  };
  for(const key of Object.keys(pinned)) {
    const path="node_modules/"+key;
    const bytes=readFileSync(path);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(pinned[key]);
    sources[path]=bytes.toString("utf8");
  }
  withModuleGraphFixture(sources,(_,directory)=>{
    expect(nodeModuleObservation(join(directory,"entry.cjs"))).toEqual({kind:"return",value:{type:"boolean",value:true}});
    const result=runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:100000},directory);
    expect(result.completion).toMatchObject({value:true});
    for(const file of Object.keys(sources))expect(result.input.sources.has(join(directory,file))).toBe(true);
  });
});

test("inherited setter stops after evaluating the right-hand side",()=>{
  const [done,after]=run('const o={};let n=0;o.__proto__=++n;');
  expect(done).toMatchObject({kind:"unsupported"});
  expect(after.value.scope.n).toMatchObject({value:1});
});
