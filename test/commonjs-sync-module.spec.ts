import {join} from "path";
import { createCommonJSLoader, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { ESObject } from "../src/Object";
import { ExecutionContext } from "../src/execution-context/ExecutionContext";
import { assertPinnedNode, compareModuleGraph, withModuleGraphFixture, nodeModuleObservation } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

const forwarding = `
  import api from "./impl.cjs";
  export default api;
  export {api as "module.exports"};
`;

for (const value of ["undefined","null","false","0",'"hello"',"{__esModule:true,default:1}", "function answer(){return 42;}"]) {
  test("a synchronous module forwards the actual CommonJS export "+value,()=>{
    const sources={
      "entry.cjs":`
        const first=require("example");
        module.exports=first===require("example") && first===require("./node_modules/example/impl.cjs");
      `,
      "node_modules/example/package.json":JSON.stringify({exports:{".":{"module-sync":"./bridge.mjs","default":"./fallback.cjs"}}}),
      "node_modules/example/bridge.mjs":forwarding,
      "node_modules/example/fallback.cjs":'throw "unexpected fallback";',
      "node_modules/example/impl.cjs":"module.exports="+value+";"
    };
    expect(compareModuleGraph(sources).loaded).toMatchObject({value:true});
  });
}

test("a forwarded object retains identity after the child replaces module.exports",()=>{
  expect(compareModuleGraph({
    "entry.cjs":`
      const initial=require("./bridge.mjs");
      initial.change();
      module.exports=require("./bridge.mjs")===initial && require("./impl.cjs")===42;
    `,
    "bridge.mjs":forwarding,
    "impl.cjs":"module.exports={change:function(){module.exports=42;}};"
  }).loaded).toMatchObject({value:true});
});

test("throwing child is retried directly but the failed ES module retains the original exception",()=>{
  expect(compareModuleGraph({
    "entry.cjs":`
      let first,second,direct;
      try{require("./bridge.mjs");}catch(e){first=e;}
      try{require("./bridge.mjs");}catch(e){second=e;}
      try{require("./impl.cjs");}catch(e){direct=e;}
      module.exports=!!first && first===second && first!==direct && !!direct;
    `,
    "bridge.mjs":forwarding, "impl.cjs":"throw {};"
  }).loaded).toMatchObject({value:true});
});

for(const [name,source] of [
  ["namespace", 'import api from "./impl.cjs";export default api;'],
  ["side effect", 'import "./other.cjs";'+forwarding],
  ["top-level execution", forwarding+'throw "effect";'],
  ["top-level await", forwarding+'await 0;'],
  ["bare import",forwarding.replace("./impl.cjs","impl")],
  ["extension lookup",forwarding.replace("./impl.cjs","./impl")],
  ["non-local URL",forwarding.replace("./impl.cjs","./impl.cjs?x")],
  ["nested ESM",forwarding.replace("./impl.cjs","./other.mjs")]
]) test("unsupported "+name+" preserves a successful sibling",()=>{
  const files={
    "/app/main.cjs":'module.exports=flag?require("./bridge.mjs"):42;',
    "/app/bridge.mjs":source,
    "/app/impl.cjs":"throw 1;",
    "/app/other.cjs":"throw 2;",
    "/app/other.mjs":forwarding
  };
  const [done]=createCommonJSLoader(files).load("/app/main.cjs",
    ExecutionContext({...nodeInitialExecutionContext.value,global:ESObject({...nodeInitialExecutionContext.value.global.properties,flag:ESBoolean()})}));
  if(!isForkedCompletion(done))throw Error("Expected an incomplete import");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[0]).toMatchObject({value:42});
});

for (const entry of ["./bridge.mjs", "./impl.cjs"]) {
  test("a cycle involving a wrapper stays unresolved from " + entry, () => {
    const [result] = createCommonJSLoader({
      "/entry.cjs": 'require("' + entry + '");',
      "/bridge.mjs": forwarding,
      "/impl.cjs": 'require("./bridge.mjs");'
    }).load("/entry.cjs", nodeInitialExecutionContext);
    expect(result).toMatchObject({kind:"unsupported", message:expect.stringMatching(/cycle/)});
  });
}

for (const ext of [".js", ".cjs"]) {
  for (const direct of [true, false]) {
    test("wrappers share the first completed export for " + ext + " direct first " + direct, () => {
      const child = "./impl" + ext;
      const source = forwarding.replace("./impl.cjs", child);
      expect(compareModuleGraph({
        "entry.cjs": `
          const initial = require("${direct ? child : "./bridge.mjs"}");
          initial.change();
          const next = require("./other.mjs");
          module.exports = next === initial && next.changed === true &&
            require("./bridge.mjs") === initial && require("${child}") === 42;
        `,
        "bridge.mjs": source, "other.mjs": source,
        ["impl" + ext]: "module.exports={change:function(){this.changed=true;module.exports=42;}};"
      }).loaded).toMatchObject({value:true});
    });
  }
}

for (const value of ["undefined", "null", "false", "0"]) {
  test("preloaded primitive " + value + " is a completed snapshot", () => {
    expect(compareModuleGraph({
      "entry.cjs": `
        const initial = require("./impl.cjs");
        module.exports = initial === ${value} && require("./bridge.mjs") === initial;
      `,
      "bridge.mjs": forwarding,
      "impl.cjs": "module.exports=" + value + ";"
    }).loaded).toMatchObject({value:true});
  });
}

test("a second wrapper after failure stays unresolved even after successful direct retry", () => {
  const [result] = createCommonJSLoader({
    "/entry.cjs": `
      try { require("./bridge.mjs"); } catch (e) {}
      require("./impl.cjs");
      require("./other.mjs");
    `,
    "/bridge.mjs": forwarding, "/other.mjs": forwarding,
    "/state.cjs": "module.exports={first:true};",
    "/impl.cjs": 'const state=require("./state.cjs");if(state.first){state.first=false;throw 1;}module.exports=42;'
  }).load("/entry.cjs",nodeInitialExecutionContext);
  expect(result).toMatchObject({kind:"unsupported", message:expect.stringMatching(/wrapper/)});
});

test("a conditional preload snapshots the original object only on its branch", () => {
  const [result] = createCommonJSLoader({
    "/entry.cjs": `
      const first = flag ? require("./impl.cjs") : null;
      if (flag) first.change();
      const forwarded = require("./bridge.mjs");
      const direct = require("./impl.cjs");
      module.exports = flag ? forwarded === first && direct === 42 : forwarded === direct;
    `,
    "/bridge.mjs": forwarding,
    "/impl.cjs": "module.exports={change:function(){module.exports=42;}};"
  }).load("/entry.cjs",ExecutionContext({...nodeInitialExecutionContext.value,
    global:ESObject({...nodeInitialExecutionContext.value.global.properties,flag:ESBoolean()})}));
  expect(result).toMatchObject({value:true});
});

test("a conditional first import shares the snapshot only on the initialized path",()=>{
  const [result]=createCommonJSLoader({
    "/entry.cjs":`
      const initial=flag?require("./bridge.mjs"):null;
      const current=require("./bridge.mjs");
      module.exports=flag?current===initial:current!==initial;
    `,
    "/bridge.mjs":forwarding,
    "/impl.cjs":"module.exports={};"
  }).load("/entry.cjs",ExecutionContext({...nodeInitialExecutionContext.value,
    global:ESObject({...nodeInitialExecutionContext.value.global.properties,flag:ESBoolean()})}));
  expect(result).toMatchObject({value:true});
});
const bridge=(file="./x.cjs")=>'import impl from "' + file + '"; export default impl; export {impl as "module.exports"};';
for(const [title,extra,expected] of [
 ["missing file",{},"ERR_MODULE_NOT_FOUND"],
 ["extension fallback",{"x.cjs.js":"module.exports=4;"},"ERR_MODULE_NOT_FOUND"],
 ["directory malformed",{"x.cjs/package.json":"{"},"ERR_UNSUPPORTED_DIR_IMPORT"],
 ["directory broken main",{"x.cjs/package.json":'{"main":"./bad.js"}'},"ERR_UNSUPPORTED_DIR_IMPORT"],
 ["directory valid",{"x.cjs/index.js":"module.exports=5;"},"ERR_UNSUPPORTED_DIR_IMPORT"],
 ["relative self",{"package.json":'{"name":"./x.cjs","exports":"./absent.cjs"}', "x.cjs":"module.exports=3;"},"success"]
] as [string,{[key:string]:string},string][])test(title,()=>{
 const entry='try{const x=require("./a.mjs");module.exports=x===3?"success":"wrong";}catch(e){module.exports=e.code;}';
 withModuleGraphFixture({"entry.cjs":entry,"a.mjs":bridge(),...extra},(files,dir)=>{
  const name=join(dir,"entry.cjs");
  expect(nodeModuleObservation(name)).toMatchObject({kind:"return",value:{value:expected}});
  const [done]=createCommonJSLoader(files).load(name,nodeInitialExecutionContext);
  if(expected==="success")expect(done).toMatchObject({value:expected});
  else expect(done).toMatchObject({kind:"unsupported",message:expect.stringContaining("exact sibling")});
 });
});
function run(entry:string,extra:{[key:string]:string}){
 const initial=ExecutionContext({...nodeInitialExecutionContext.value,global:ESObject({...nodeInitialExecutionContext.value.global.properties,flag:ESBoolean()})});
 return createCommonJSLoader({"/a/entry.cjs":entry,"/a/a.mjs":bridge(),"/a/x.cjs":"module.exports=3;",...extra}).load("/a/entry.cjs",initial);
}
const read='module.exports=flag?require("./a.mjs"):7;';
function guarded(files:{[key:string]:string},entry=read){
 const [done]=run(entry,files);
 if(!isForkedCompletion(done))throw Error("missing fork: "+(done as any).type);
 expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
 expect(done.alternate[0]).toMatchObject({value:7});
}
test("ambiguous JS dependency with ESM syntax",()=>guarded({"/a/a.mjs":bridge("./x.js"),"/a/x.js":"export default 41;"}));
test("top level await in ambiguous JS",()=>guarded({"/a/a.mjs":bridge("./x.js"),"/a/x.js":"await 0; export default 1;"}));
test("malformed ambiguous JS",()=>guarded({"/a/a.mjs":bridge("./x.js"),"/a/x.js":"(","/a/x.cjs":"module.exports=7;"}));

for (const initial of ["undefined", "null", "false"]) {
  for (const before of [true, false]) {
    test("first ESM read after " + initial + " with early replacement " + before, () => {
      expect(compareModuleGraph({
        "entry.cjs": `
          require("./impl.cjs");
          const state = require("./state.cjs");
          ${before ? "state.change(42);" : ""}
          const first = require("./bridge.mjs");
          state.change(43);
          module.exports = first === ${before && initial === "undefined" ? "42" : initial} &&
            first === require("./other.mjs") && require("./impl.cjs") === 43;
        `,
        "bridge.mjs": forwarding, "other.mjs": forwarding,
        "state.cjs": "module.exports={};",
        "impl.cjs": `module.exports=${initial};require("./state.cjs").change=function(v){module.exports=v;};`
      }).loaded).toMatchObject({value:true});
    });
  }
}

test("only an initially undefined branch reads the replacement when the first wrapper loads", () => {
  const [result] = createCommonJSLoader({
    "/entry.cjs": `
      require("./impl.cjs");
      const state = require("./state.cjs");
      state.change(42);
      const first = require("./bridge.mjs");
      state.change(43);
      const second = require("./other.mjs");
      module.exports = (flag ? first === 42 : first === null) && second === first;
    `,
    "/bridge.mjs": forwarding, "/other.mjs": forwarding,
    "/state.cjs": "module.exports={};",
    "/impl.cjs": 'module.exports=flag?undefined:null;require("./state.cjs").change=function(v){module.exports=v;};'
  }).load("/entry.cjs",ExecutionContext({...nodeInitialExecutionContext.value,
    global:ESObject({...nodeInitialExecutionContext.value.global.properties,flag:ESBoolean()})}));
  expect(result).toMatchObject({value:true});
});
