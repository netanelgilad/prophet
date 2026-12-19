import { createCommonJSLoader, createPosixPathModel, effectPaths, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { ExecutionContext } from "../src/execution-context/ExecutionContext";
import { getProperties } from "../src/execution-context/Heap";
import { ESObject, isESObject } from "../src/Object";
import { ESString } from "../src/string/String";
import { choiceOf, resolveBoolean } from "../src/symbolic";
import { Any, ESNumber, TESBoolean } from "../src/types";
import { assertPinnedNode, nodeModuleObservation, withModuleFixture } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

function source(body: string) {
  return `const path = require("node:path/posix");\n${body}`;
}
function load(body: string, inputs: Record<string, Any> = {}) {
  const { module } = createPosixPathModel();
  const global = ESObject({ ...nodeInitialExecutionContext.value.global.properties, ...inputs });
  const initial = ExecutionContext({ ...nodeInitialExecutionContext.value, global });
  const filename = "/app/extname.cjs";
  return createCommonJSLoader({ [filename]: source(body) },
    { builtins: { path: module, "path/posix": module } }).load(filename, initial);
}
function compare(body: string) {
  withModuleFixture(source(body), filename => {
    expect(nodeModuleObservation(filename)).toEqual({ kind: "return", value: { type: "boolean", value: true } });
  });
  expect(load(body)[0]).toMatchObject({ value: true });
}

test("POSIX extname matches Node for short path components and unusual UTF-16 spellings", () => {
  const paths = [""];
  let level = [""];
  for (let n = 0; n < 4; n++) {
    level = level.reduce<string[]>((out, p) => out.concat([".", "/", "a"].map(c => p + c)), []);
    paths.push(...level);
  }
  expect(paths).toHaveLength(121);
  paths.push(".config.json", "archive.tar.gz", "folder.ext/.secret", "/a.b//file", "/a.b///x.y///",
    "a.\\", "..\\", "C:\\file.ext\\", "file.\0suffix", "file.😀", "file.\ud800", "file．txt", "f.js?x#y");
  const body = "module.exports={" + paths.map((p,i) => "k" + i + ":path.extname(" + JSON.stringify(p) + ")").join(",") + "};";
  const native = withModuleFixture(source(body), filename => nodeModuleObservation(filename));
  const [result, ctx] = load(body);
  if (!isESObject(result)) throw Error("Expected extname observations");
  const values = getProperties(result, ctx);
  const entries = Object.keys(values).sort().map(k => [k, { type: "string", value: (values[k] as {value:string}).value }]);
  expect(entries).toHaveLength(paths.length);
  expect({ kind: "return", value: { type: "object", entries } }).toEqual(native);
});

test("extname excludes /.. even though pinned parse exposes a final dot", () => compare(`
  module.exports=path.extname("/../")==="" && path.parse("/../").ext==="." &&
    path.extname("../..")==="" && path.extname("/...")==="." && path.extname("..file")===".file";
`));

test("aliases, detached calls and replacements preserve the intrinsic and receiver independence", () => compare(`
  const saved=path.extname;
  const same=saved===require("path").extname && saved===require("path/posix").extname &&
    saved===require("node:path").posix.extname;
  path.extname=function(){return "changed";};
  path.parse=path.normalize=function(){throw "not used";};
  String.prototype.slice=String.prototype.lastIndexOf=function(){throw "not used";};
  module.exports=same && saved.name==="extname" && saved.length===1 &&
    saved("a.tar.gz")===".gz" && saved.call(null,"dir/.env")==="" &&
    saved.call({},"a.b//")===".b" && path.extname("x")==="changed";
`));

for (const [args, received] of [
  ["", "undefined"], ["undefined","undefined"], ["null","null"], ["-0","type number (-0)"],
  ["NaN","type number (NaN)"], ["false","type boolean (false)"]
]) test("extname argument diagnostic for " + (args || "missing"), () => compare(`
  let answer=false;
  try { path.extname(${args}); } catch(e) {
    answer=e.name==="TypeError" && e.code==="ERR_INVALID_ARG_TYPE" &&
      e.message==='The "path" argument must be of type string. Received ${received}';
  }
  module.exports=answer;
`));

test("extra arguments run before validation or nonconstructor errors", () => compare(`
  let n=0;
  function fail(){n++;throw 42;}
  try{path.extname(false,fail());}catch(e){if(e===42)n++;}
  try{new path.extname(++n);}catch(e){if(e instanceof TypeError)n++;}
  module.exports=path.extname("a.js",++n)===".js" && n===5;
`));

for (const other of ['".env"', "null"]) test("finite alternatives retain input correlation with " + other, () => {
  const body = `
    let ext="unset", caught=false;
    try{ext=path.extname(flag?"a.js":${other});}catch(e){caught=e.code==="ERR_INVALID_ARG_TYPE";}
    const js=ext===".js";
    module.exports={js,proof:flag?js&&!caught:${other==="null"?'caught && ext==="unset"':'!caught && ext===""'}};
  `;
  for (const flag of [true, false]) compare("const flag=" + flag + ";" + body + "module.exports=module.exports.proof;");
  const flag=ESBoolean();
  const [result, ctx] = load(body,{flag});
  if (!isESObject(result)) throw Error("Expected correlated results");
  const props = getProperties(result, ctx);
  expect(props.proof).toMatchObject({value:true});
  expect(resolveBoolean(props.js as TESBoolean, ctx.value.knowledge)).toBeUndefined();
  const events=effectPaths(ctx.value.effects,ctx.value.knowledge);
  // Two normal alternatives share a single conditional return. An error
  // has a different completion kind and keeps its own trace.
  expect(events.map(p=>p.events.map(e=>e.kind).join(",")).sort()).toEqual(
    other==="null" ? ["call,return","call,throw"] : ["call,return"]);
  if (other!=="null") {
    const event = events[0].events[1];
    if (event.kind!=="return") throw Error("Expected extname return");
    const choice = choiceOf(event.value);
    expect(choice && choice.condition).toBe(flag);
    expect(choice && choice.consequent).toMatchObject({value:".js"});
    expect(choice && choice.alternate).toMatchObject({value:""});
  }
});

for (const arg of ["open","{}","[]","function(){}","Symbol.iterator"]) {
  test("unsupported extname input retains only the attempted call beside a completed sibling " + arg, () => {
    const [done]=load(`
      let answer="initial";
      try{answer=path.extname(flag?${arg}:"keep.txt");}catch(e){answer="caught";}
      module.exports=answer;
    `,{flag:ESBoolean(),open:ESString()});
    if(!isForkedCompletion(done))throw Error("Expected a partial result");
    expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
    expect(done.alternate[0]).toMatchObject({value:".txt"});
    for(const [,ctx] of [done.consequent,done.alternate]){
      const events=effectPaths(ctx.value.effects,ctx.value.knowledge)[0].events;
      expect(events.map(e=>e.kind)).toEqual(ctx===done.consequent[1]?["call"]:["call","return"]);
      expect(events[0].call.operation).toBe("path.posix.extname");
    }
  });
}

test("an open number is rejected without inventing its formatted message",()=>{
  const [done]=load('try{path.extname(n);}catch(e){module.exports=e.message;}',{n:ESNumber()});
  expect(done).toMatchObject({type:"string",value:undefined});
});

for (const statement of ["path.extname.name='x'", "path.extname.length=0",
  "path.extname.call=0", "path.extname.caller", "path.extname.arguments", "path.extname.prototype",
  "Object.getOwnPropertyDescriptor(path.extname,'length')", "path.win32.extname"]) {
  test("partial metadata and platform guard for "+statement,()=>{
    const [done]=load("if(flag){"+statement+";}else module.exports=path.extname('a.txt');",{flag:ESBoolean()});
    if(!isForkedCompletion(done))throw Error("Expected guarded metadata");
    expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
    expect(done.alternate[0]).toMatchObject({value:".txt"});
  });
}
