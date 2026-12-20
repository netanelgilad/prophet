import { createCommonJSLoader, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { ESObject } from "../src/Object";
import { ExecutionContext } from "../src/execution-context/ExecutionContext";
import { assertPinnedNode, compareModuleGraph } from "./commonjs/oracle";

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

for(const scenario of ["preloaded","cycle","second wrapper"])test("unmodeled "+scenario+" cannot look like success",()=>{
  const [result]=createCommonJSLoader({
    "/entry.cjs":(scenario==="preloaded"?'require("./impl.cjs");':scenario==="second wrapper"?'require("./other.mjs");':'')+'require("./bridge.mjs");',
    "/bridge.mjs":forwarding,"/other.mjs":forwarding,
    "/impl.cjs":scenario==="cycle"?'require("./bridge.mjs");':'module.exports=1;'
  }).load("/entry.cjs",nodeInitialExecutionContext);
  expect(result).toMatchObject({kind:"unsupported",message:expect.stringMatching(/cycle|preloaded|wrapper/)});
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
