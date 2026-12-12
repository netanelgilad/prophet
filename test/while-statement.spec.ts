import { execFileSync } from "child_process";
import { evaluateCode, isExecutionBoundary, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { BranchResult } from "../src/execution-context/branches";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { createConsoleModel } from "../src/node/console";
import { resolveBoolean } from "../src/symbolic";
import { Any, Undefined } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

function run(source: string, inputs: Record<string, Any> = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, inputs));
}

function native(source: string) {
  const output = execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["--no-global-search-paths", "-e", source + ";process.stdout.write(String(proof));"],
    { encoding: "utf8", timeout: 10000 });
  expect(output).toBe("true");
}

function leaves(result: BranchResult): BranchResult[] {
  return isForkedCompletion(result[0])
    ? leaves(result[0].consequent).concat(leaves(result[0].alternate)) : [result];
}

for (const [name, source] of [
  ["zero trips hoist var, skip the body and evaluate the guard", `
    let n=0; while ((n++, "")) { var skipped=1; throw 1; }
    const proof=n===1 && skipped===undefined;`],
  ["condition assignment saves the terminal null and visits current elements", `
    const entries=[{x:1},{x:2},{x:3},null]; let i=0,sum=0,item;
    function next(){return entries[i++];}
    while(item=next()){if(i===1)entries[2].x=7; if(i===2)continue;sum+=item.x;}
    const proof=sum===8 && i===4 && item===null;`],
  ["empty statement and repeated side effects", `
    let i=0; while (i++<3);
    const proof=i===4;`],
  ["iterations retain fresh block captures and restore the outer environment", `
    const get=[];let i=0;const n=99;
    while(i<3){const n=i++;get.push(()=>n);}
    const proof=get[0]()===0 && get[1]()===1 && get[2]()===2 && n===99;`],
  ["nested for and while consume only their own jumps", `
    let n=0;
    for(let i=0;i<2;i++){let j=0;while(++j<5){if(j===1)continue;if(j===3)break;n+=j;}}
    while(n<6){for(;;){n++;break;}continue;}
    const proof=n===6;`],
  ["abrupt tests and body exits respect finally", `
    let n=0,log="";
    function test(){if(++n===3)throw 9;return n;}
    try{while(test()){try{if(n===1)continue;log+="b";}finally{log+="f";}}}
    catch(e){log+=e;}
    function f(){while(true){try{return 8;}finally{log+="r";}}}
    const proof=f()===8 && n===3 && log==="fbf9r";`],
  ["finally can override a continue or a pending return", `
    function f(){let i=0;while(i<3){i++;try{if(i===1)continue;return 7;}
      finally{if(i===1)continue;break;}}return i;}
    const proof=f()===2;`],
  ["exact body-entry limit allows one final false test", `
    let i=0,n=0;while(i++<1024)n++;
    const proof=i===1025 && n===1024;`]
]) test("while " + name, () => {
  native(source);
  const [done, after] = run(source);
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
  expect(after.value.loopBudget).toBeUndefined();
});

test("guard assignments keep symbolic break, continue and return histories distinct", () => {
  const source = `
    let n=0,item,cleanup=0;
    function next(){n++;return n===1?{x:1}:flag?null:{x:2};}
    function f(){while(item=next()){
      try{if(item.x===1)continue; if(other)break;return 9;}finally{cleanup++;}
    }return 5;}
    const value=f();
    const proof=flag ? n===2 && cleanup===1 && item===null && value===5 :
      n===2 && cleanup===2 && item.x===2 && (other ? value===5 : value===9);
    const unknown=value===5;
  `;
  for(const flag of [true,false]) for(const other of [true,false]) {
    native("const flag="+flag+", other="+other+";"+source);
  }
  const [done,after]=run(source,{flag:ESBoolean(),other:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
  expect(after.value.scope.unknown).toMatchObject({value:undefined});
});

test("a stopped test retains output and skips finalization while its sibling continues", () => {
  const flag=ESBoolean(), output=createConsoleModel();
  const result=run(`
    let i=0;
    try {while((console.log("test"), i++===0 || (flag && Array.from([])))) {
      console.log("body");
    }} finally {console.log("finally");}
    console.log("tail");
  `,{flag,console:output.module});
  const paths=leaves(result);
  expect(paths).toHaveLength(2);
  for (const [value,after] of paths) {
    const stopped=resolveBoolean(flag,after.value.knowledge);
    expect(stopped).toBeDefined();
    expect(isExecutionBoundary(value)).toBe(stopped);
    expect(after.value.scope.i).toMatchObject({value:2});
    expect(after.value.loopBudget).toBeUndefined();
    expect(output.inspectOutput(after)[0].chunks.map(c=>c.value)).toEqual(
      ["test\n","body\n","test\n",...(stopped?[]:["finally\n","tail\n"])]);
  }
});

test("the guard runs before a refused body entry, preserving a completed symbolic sibling", () => {
  const flag=ESBoolean();
  const result=run(`
    let tests=0,bodies=0,finished=false;
    try{while((++tests,flag)){bodies++;}}finally{finished=true;}
  `,{flag});
  const paths=leaves(result);
  expect(paths).toHaveLength(2);
  for (const [value,after] of paths) {
    const stopped=resolveBoolean(flag,after.value.knowledge);
    expect(stopped).toBeDefined();
    if (stopped) expect(value).toMatchObject({type:"ExecutionBoundary",kind:"budget",
      message:expect.stringMatching(/While loop.*iteration/)});
    else expect(value).toBe(Undefined);
    expect(after.value.scope.tests).toMatchObject({value:stopped?1025:1});
    expect(after.value.scope.bodies).toMatchObject({value:stopped?1024:0});
    expect(after.value.scope.finished).toMatchObject({value:!stopped});
    expect(after.value.loopBudget).toBeUndefined();
  }
});

test("nested loops restore outer budgets instead of resetting them", () => {
  const [done,after]=run("let n=0;while(n<1025){while(true){n++;break;}}");
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
  expect(after.value.scope.n).toMatchObject({value:1024});
  expect(after.value.loopBudget).toBeUndefined();
});

test("the shared frontier cap keeps prior completed leaves", () => {
  const paths=leaves(run(`
    let i=0,n=0;while(i++<13){if(Math.random()<0.5)continue;n++;}
    const finished=true;
  `));
  expect(paths.some(([v])=>isExecutionBoundary(v))).toBe(true);
  expect(paths.some(([v])=>v===Undefined)).toBe(true);
  for (const [v,after] of paths) {
    if (isExecutionBoundary(v)) expect(v).toMatchObject({kind:"budget",
      message:expect.stringMatching(/While loop.*shared/)});
    else expect(after.value.scope.finished).toMatchObject({value:true});
  }
});

test("a reached eval loop with a residual body value cannot invent undefined", () => {
  const [done,after]=run('let n=0; const v=eval("while(n<1){n++;42;}");');
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(after.value.scope.n).toMatchObject({value:1});
});

test("unknown test kinds preserve their selected prefix and a terminating sibling", () => {
  const flag=ESBoolean();
  const paths=leaves(run("let n=0;while((n++,flag?opaque:false)){n=99;}n++;",
    {flag,opaque:{type:"unclassified"}}));
  expect(paths).toHaveLength(2);
  for (const [value,after] of paths) {
    const stopped=resolveBoolean(flag,after.value.knowledge);
    expect(stopped).toBeDefined();
    if (stopped) expect(value).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    else expect(value).toBe(Undefined);
    expect(after.value.scope.n).toMatchObject({value:stopped?1:2});
  }
});

test("guard throws retain the prefix beside normally processed later iterations", () => {
  const source=`
    let reads=0,bodies=0,caught=false;
    function read(){if(++reads===2&&flag)throw "stop";return reads<3;}
    try{while(read()){bodies++;}}catch(e){caught=e==="stop";}
    const proof=flag?caught && bodies===1 && reads===2:!caught && bodies===2 && reads===3;
  `;
  for(const flag of [true,false]) native("const flag="+flag+";"+source);
  const [done,after]=run(source,{flag:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
});

test("direct eval can establish undefined on a zero-trip path and an empty body", () => {
  const source=`
    let n=0;
    const a=eval("8;while(false){42;}"), b=eval("9;while(n++<2){}");
    const proof=a===undefined && b===undefined && n===3;
  `;
  native(source);
  const [done,after]=run(source);
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
});

for (const statement of [
  "if(true) while(i++<1){42;}",
  "{while(i++<1){42;}}",
  "try{while(i++<1){42;}}finally{}",
  "try{throw 0;}catch(e){while(i++<1){42;}}",
  "while(i++<1){42;}{}",
  "while(i++<1){42;}{{;var x;}}",
  "for(let j=0;j<1;j++){while(i++<1){42;}}",
  "for(const k in {x:0}){while(i++<1){42;}break;}"
]) test("eval requires the loop completion through "+statement, () => {
  const source='let i=0; const answer=eval("'+statement+'");const proof=answer===42 && i===2;';
  native(source);
  const [done,after]=run(source);
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(after.value.scope.i).toMatchObject({value:2});
});

test("eval discards overwritten loop results, keeps trailing effects and ignores normal finally values", () => {
  const source=`
    let i=0;
    const a=eval("{while(i++<1){42;}7;{var effect=++i;}}");
    const b=eval("try{8;}finally{while(i++<4){42;}}");
    const c=eval("if(false) while(i++<9){42;} else 9;");
    const d=eval("while(i++<6){42;}undefined;{}");
    const proof=a===7 && effect===3 && b===8 && c===9 && d===undefined && i===7;
  `;
  native(source);
  const [done,after]=run(source);
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
});

test("only the selected eval branch needs a loop result", () => {
  const source='let i=0;const answer=eval("if(flag){while(i++<1){42;}}else{7;}");';
  const flag=ESBoolean();
  const paths=leaves(run(source,{flag}));
  expect(paths).toHaveLength(2);
  for(const [done,after] of paths){
    const stopped=resolveBoolean(flag,after.value.knowledge);
    expect(stopped).toBeDefined();
    if(stopped) expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    else {
      expect(done).toBe(Undefined);
      expect(after.value.scope.answer).toMatchObject({value:7});
    }
    expect(after.value.scope.i).toMatchObject({value:stopped?2:0});
  }
});

test("an if with a direct bare break replaces the prior loop value with undefined", () => {
  const source=`
    let i=0;
    const a=eval("while(true){42;if(i++===2)break;}");
    const b=eval("for(const k in {x:0}){42;if(false){}else break;}");
    const proof=a===undefined && b===undefined && i===3;
  `;
  native(source);
  const [done,after]=run(source);
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
});

test("a break carrying a block's prior expression cannot establish undefined", () => {
  const source='const answer=eval("while(true){if(true){42;break;}}"); const proof=answer===42;';
  native(source);
  expect(run(source)[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
});
