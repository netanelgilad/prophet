import { execFileSync } from "child_process";
import { evaluateCode, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { Undefined } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

function compareProof(source:string) {
  const native = execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["--no-global-search-paths", "-e", source + "process.stdout.write(JSON.stringify(proof));"],
    {encoding:"utf8",timeout:10000,env:{}});
  expect(native).toBe("true");
  const [done, context] = evaluateCode(source, nodeInitialExecutionContext);
  expect(done).toBe(Undefined);
  expect(context.value.scope.proof).toMatchObject({value:true});
}

test("presence distinguishes concise methods, arrows and ordinary functions", () => {
  compareProof(`
    const obj = { method(){return this;}, ["computed"](){}, regular:function(){}, arrow:()=>1 };
    const proof = !("prototype" in obj.method) && !("prototype" in obj.computed) &&
      !("prototype" in obj.arrow) && "prototype" in obj.regular && obj.method() === obj;
  `);
});

test("key conversion retains the chosen receiver across rebinding and thrown conversion", () => {
  const [done,context] = evaluateCode(`
    let target={}, trace="", found=false;
    const old=target;
    const key={toString(){
      trace+="K";
      target={};
      if (flag) { old.x=undefined; return "x"; }
      throw "stop";
    }};
    try { found=key in target; trace+="!"; } catch(e) { trace+=e; }
    const proof = !("x" in target) && (flag ? (found && trace==="K!" && "x" in old)
      : (!found && trace==="Kstop" && !("x" in old)));
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(done).toBe(Undefined);
  expect(context.value.scope.proof).toMatchObject({value:true});
  expect(context.value.scope.found).toMatchObject({value:undefined});
});

test("nested parentheses preserve both grouped and ungrouped membership with short circuiting", () => {
  compareProof(`
    const entry={ok:1};
    let log="";
    function key(){ log+="k"; return "ok"; }
    function obj(){ log+="o"; return entry; }
    const a = false === key() /* ) */ in /* ( */ obj();
    const b = ((false === key())) in obj();
    const c = (true || key()) in {true:0};
    const d = true || (key()) in (obj());
    const e = (false || key() in obj()) && ("ok" in entry === "ok" in (entry));
    const proof = !a && !b && c && d && e && log==="kokoko";
  `);
});
