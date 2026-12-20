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
  const filename = "/app/components.cjs";
  return createCommonJSLoader({ [filename]: source(body) },
    { builtins: { path: module, "path/posix": module } }).load(filename, initial);
}
function compare(body: string) {
  withModuleFixture(source(body), filename => {
    expect(nodeModuleObservation(filename)).toEqual({ kind: "return", value: { type: "boolean", value: true } });
  });
  expect(load(body)[0]).toMatchObject({ value: true });
}

test("dirname and basename preserve unnormalized POSIX components and pinned suffix behavior", () => {
  const paths = ["", ".", "..", "/", "//", "///", "//a", "///a", "a//", "x/..", "./a", "/a//b//",
    "folder.x/file.tar.gz", "folder/.ext", "C:\\x\\file.js", "a/\0b", "a/😀", "a/\ud800", "file.ext/",
    "a//a///", "a/a/", "/.//", "x/.ext//", "/aa/..//", "//a/b/", "a/b/a/", "a/aa", "a//./../a"];
  const calls: string[] = [];
  for (const path of paths) {
    const p = JSON.stringify(path);
    calls.push("path.dirname(" + p + ")", "path.basename(" + p + ")");
    for (const suffix of ["", path, "a", "aa", "/a", ".", "/", ".ext", ".gz", ".js", "\ud800", "\ude00"]) {
      calls.push("path.basename(" + p + "," + JSON.stringify(suffix) + ")");
    }
  }
  // Keep the guest object literal and native observation bounded per batch.
  for (let offset = 0; offset < calls.length; offset += 96) {
    const batch = calls.slice(offset, offset + 96);
    const body = "module.exports={" + batch.map((c,i) => "k" + i + ":" + c).join(",") + "};";
    const native = withModuleFixture(source(body), filename => nodeModuleObservation(filename));
    const [result, ctx] = load(body);
    if (!isESObject(result)) throw Error("Expected POSIX component observations");
    const values = getProperties(result, ctx);
    const entries = Object.keys(values).sort().map(k => [k, {type:"string", value:(values[k] as {value:string}).value}]);
    expect(entries).toHaveLength(batch.length);
    expect({kind:"return", value:{type:"object", entries}}).toEqual(native);
  }
});

test("metadata, detached aliases and captured operations agree with Node", () => compare(`
  const d=path.dirname,b=path.basename;
  const same=d===require("path").dirname && b===require("path/posix").basename &&
    b===require("node:path").posix.basename;
  path.dirname=path.basename=function(){return "new";};
  path.parse=path.normalize=path.extname=function(){throw "unused";};
  String.prototype.slice=String.prototype.lastIndexOf=function(){throw "unused";};
  module.exports=same && b.name==="basename" && b.length===2 && d.name==="dirname" && d.length===1 &&
    d.call(null,"//file")==="//" && d("a//b/")==="a/" && b.call({},"dir/foo","foo")==="foo" &&
    b("foo","foo")==="" && b("dir/file.ext/",".ext")==="file" &&
    b("/a/","/a")==="a/" && b("foo",undefined)==="foo" && path.basename("x")==="new";
`));

test("view-style fallback composes resolve, dirname, basename, suffix and join in order", () => {
  const body=`
    const loc=path.resolve("/templates","admin/index.ejs"), dir=path.dirname(loc), file=path.basename(loc);
    module.exports=path.join(dir,path.basename(file,".ejs"),"index.ejs")==="/templates/admin/index/index.ejs";
  `;
  compare(body);
  const [,ctx]=load(body);
  expect(effectPaths(ctx.value.effects,ctx.value.knowledge)[0].events.filter(e=>e.kind==="call")
    .map(e=>e.call.operation)).toEqual(["resolve","dirname","basename","basename","join","normalize"]
      .map(method=>"path.posix."+method));
});

for (const [expression,name,received] of [
  ["dirname()", "path","undefined"], ["dirname(-0)", "path","type number (-0)"],
  ["basename()", "path","undefined"], ["basename(null,undefined)", "path","null"],
  ["basename(false,'x')","path","type boolean (false)"], ["basename(null,3)", "suffix","type number (3)"],
  ["basename({},null)", "suffix","null"], ["basename('a',true)", "suffix","type boolean (true)"]
]) test("Node validation order for " + expression, () => compare(`
  let ok=false;
  try{path.${expression};}catch(e){
    ok=e.name==="TypeError" && e.code==="ERR_INVALID_ARG_TYPE" &&
      e.message==='The "${name}" argument must be of type string. Received ${received}';
  }
  module.exports=ok;
`));

test("argument evaluation precedes validation and construction errors", () => compare(`
  let n=0;
  function fail(){n++;throw 7;}
  try{path.basename(3,4,fail());}catch(e){if(e===7)n++;}
  try{new path.dirname(++n);}catch(e){if(e instanceof TypeError)n++;}
  try{new path.basename(++n);}catch(e){if(e instanceof TypeError)n++;}
  module.exports=path.dirname("x",++n)==="." && path.basename("x",undefined,++n)==="x" && n===8;
`));

test("conditional component choices retain correlated returns and uncertain observations", () => {
  const body=`
    const p=flag?"//a/f.html":"b/f.ejs", suffix=flag?".html":".ejs";
    const d=path.dirname(p), b=path.basename(p,suffix);
    module.exports={proof:b==="f" && (flag?d==="//a":d==="b"),which:d==="b"};
  `;
  for(const flag of [true,false])compare("const flag="+flag+";"+body+"module.exports=module.exports.proof;");
  const [result,ctx]=load(body,{flag:ESBoolean()});
  if(!isESObject(result))throw Error("Expected both outcomes");
  const {proof,which}=getProperties(result,ctx);
  expect(proof).toMatchObject({value:true});
  expect(resolveBoolean(which as TESBoolean,ctx.value.knowledge)).toBeUndefined();
  const paths=effectPaths(ctx.value.effects,ctx.value.knowledge);
  expect(paths.map(p=>p.events.map(e=>e.kind))).toEqual([["call","return","call","return"]]);
  const event=paths[0].events[1];
  if(event.kind!=="return")throw Error("Expected dirname return");
  expect(choiceOf(event.value)).toBeDefined();
});

for (const op of ['dirname(flag?null:"a/f")','basename("a/f.ext",flag?false:".ext")']) {
  test("conditional validation keeps both completion histories "+op,()=>{
    const [done,ctx]=load(`
      let result="",caught=false;
      try{result=path.${op};}catch(e){caught=e.code==="ERR_INVALID_ARG_TYPE";}
      module.exports=flag?caught && result==="":!caught && result==="${op.startsWith("dirname")?"a":"f"}";
    `,{flag:ESBoolean()});
    expect(done).toMatchObject({value:true});
    expect(effectPaths(ctx.value.effects,ctx.value.knowledge).map(p=>p.events.map(e=>e.kind).join(",")).sort())
      .toEqual(["call,return","call,throw"]);
  });
}

for (const op of ['dirname(flag?open:"a/f")','dirname(flag?{}:"a/f")','basename(flag?open:"a/f")',
  'basename("a/f",flag?open:"")','basename("a/f",flag?[]:undefined)','basename(flag?Symbol.iterator:"a/f")']) {
  test("unknown text and diagnostics preserve the completed sibling "+op,()=>{
    const [done]=load(`try{module.exports=path.${op};}catch(e){module.exports="caught";}`,
      {flag:ESBoolean(),open:ESString()});
    if(!isForkedCompletion(done))throw Error("Expected partial completion");
    expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
    expect(done.alternate[0]).toMatchObject({value:op.startsWith("dirname")?"a":"f"});
    for(const [,ctx] of [done.consequent,done.alternate]){
      const events=effectPaths(ctx.value.effects,ctx.value.knowledge)[0].events;
      expect(events.map(e=>e.kind)).toEqual(ctx===done.consequent[1]?["call"]:["call","return"]);
      expect(events[0].call.operation).toBe("path.posix."+op.split("(")[0]);
    }
  });
}

test("validate both types before requiring concrete text",()=>{
  const [done]=load(`
    let n=0;
    try{path.basename(null,open);}catch(e){if(e.message==='The "path" argument must be of type string. Received null')n++;}
    try{path.basename(open,false);}catch(e){if(e.message==='The "suffix" argument must be of type string. Received type boolean (false)')n++;}
    module.exports=n===2;
  `,{open:ESString()});
  expect(done).toMatchObject({value:true});
  const [message]=load('try{path.basename("x",n);}catch(e){module.exports=e.message;}',{n:ESNumber()});
  expect(message).toMatchObject({type:"string",value:undefined});
});

for(const op of ["path.dirname.call=1","path.basename.length=1","path.dirname.arguments","path.basename.prototype",
  "path.basename.call=1","Object.getOwnPropertyDescriptor(path.dirname,'length')","path.win32.basename"]){
  test("method metadata and platform guards "+op,()=>{
    const [done]=load("if(flag){"+op+";}else module.exports=path.basename('a/f');",{flag:ESBoolean()});
    if(!isForkedCompletion(done))throw Error("Expected guarded metadata");
    expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
    expect(done.alternate[0]).toMatchObject({value:"f"});
  });
}
