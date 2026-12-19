import { execFileSync } from "child_process";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { opaqueReference } from "../src/execution-context/opaque-reference";
import { ESObject } from "../src/Object";
import { resolveBoolean } from "../src/symbolic";
import { Any, TESBoolean } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
function run(source:string, inputs:Record<string, Any> = {}) {
  return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,inputs));
}

for (const [title,source] of [
  ["dictionary and own data key", `
    const o={a:1,"__proto__":null,["__proto__"]:3,b:2};
    const proof=Object.getPrototypeOf(o)===null && o.toString===undefined &&
      o.__proto__===3 && Object.keys(o).join(",")==="a,__proto__,b";`],
  ["method and shorthand remain named data", `
    const __proto__=4;
    const proof=({__proto__}).__proto__===4 && ({__proto__(){return 5;}}).__proto__()===5;`],
  ["earlier spread and computed keys, later writes and parent alias", `
    const p={z:5};
    const o={...{a:1},["__proto__"]:6,__proto__:p,b:3};
    p.z=7;
    const proof=o.z===7 && o.a===1 && o.b===3 && o.__proto__===6 &&
      Object.getPrototypeOf(o)===p && Object.keys(o).join(",")==="a,__proto__,b";`],
  ["well-known symbols are ignored", `
    const o={__proto__:Symbol.iterator};
    const proof=Object.getPrototypeOf(o)===Object.prototype && !o.hasOwnProperty("__proto__");`],
  ["primitive expression evaluated exactly once", `
    let n=0;
    const o={a:++n,__proto__:++n,b:++n};
    const proof=n===3 && o.a===1 && o.b===3 && Object.getPrototypeOf(o)===Object.prototype &&
      !o.hasOwnProperty("__proto__");`],
  ["abrupt expression stops before next entry", `
    let n=0,proof=false;
    function fail(){throw ++n;}
    try{const o={a:++n,__proto__:fail(),b:++n};}catch(e){proof=e===2 && n===2;}`],
  ["literal definition shadows read-only inherited data", `
    const p=Object.defineProperty({},"x",{value:1});
    const o={__proto__:p,x:3};
    const proof=o.x===3 && p.x===1;`]
]) test(title,()=>{
  expect(execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,
    ["-e",source+";process.stdout.write(String(proof));"],{encoding:"utf8",timeout:5000})).toBe("true");
  expect(run(source)[1].value.scope.proof).toMatchObject({value:true});
});

test("conditional parent keeps alias, earlier keys and later effects isolated",()=>{
  const [,after]=run(`
    const p={x:1};
    let n=0;
    const o={[flag?"left":"right"]:++n,__proto__:flag?p:null,b:++n};
    p.x=9;
    const inherited=o.x===9;
    const proof=n===2 && o.b===2 && (flag ?
      o.left===1 && o.right===undefined && inherited && Object.getPrototypeOf(o)===p :
      o.right===1 && o.left===undefined && o.x===undefined && Object.getPrototypeOf(o)===null);`,
    {flag:ESBoolean()});
  expect(after.value.scope.proof).toMatchObject({value:true});
  expect(resolveBoolean(after.value.scope.inherited as TESBoolean,[])).toBeUndefined();
});

for(const parent of [{},opaqueReference(ESObject())]){
  test("unclassified or opaque prototype preserves its successful sibling",()=>{
    const [done]=run(`
      let n=0;
      const o={a:++n,__proto__:flag?parent:null,b:++n};
      const proof=n===2 && o.b===2 && o.a===1 && Object.getPrototypeOf(o)===null;`,
      {flag:ESBoolean(),parent});
    if(!isForkedCompletion(done))throw Error("Expected split");
    expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
    expect(done.consequent[1].value.scope.n).toMatchObject({value:1});
    expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
  });
}

test("a symbolic primitive is ignored without choosing its truth value",()=>{
  const [,after]=run(`
    const o={__proto__:flag,flag};
    const undecided=o.flag;
    const proof=Object.getPrototypeOf(o)===Object.prototype && !o.hasOwnProperty("__proto__");`,
    {flag:ESBoolean()});
  expect(after.value.scope.proof).toMatchObject({value:true});
  expect(resolveBoolean(after.value.scope.undecided as TESBoolean,[])).toBeUndefined();
});

test.each(["[]","function(){}"])("unsupported prototype %s stops after earlier effects",parent=>{
  const [done,after]=run("let n=0; const o={a:++n,__proto__:"+parent+",b:++n};");
  expect(done).toMatchObject({kind:"unsupported",message:"Object literal requires a null or ordinary prototype"});
  expect(after.value.scope.n).toMatchObject({value:1});
});
