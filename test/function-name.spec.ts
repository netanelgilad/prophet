import { execFileSync } from "child_process";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { ESString } from "../src/string/String";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { Undefined } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

function native(source: string) {
  return execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["--no-global-search-paths", "-e", source + ";process.stdout.write(String(proof));"],
    {encoding: "utf8", timeout: 10000, env: {NODE_OPTIONS: "", NODE_PATH: ""}});
}

for (const [name, source] of [
  ["hoisted declarations, internal names and aliases", `
    const first = handler.name;
    function handler() { return handler.name; }
    const alias = handler, expr = function inside() { return inside.name; };
    const proof = first === "handler" && alias.name === handler() && expr.name === "inside" &&
      expr() === expr.name && handler.hasOwnProperty("name") && "name" in expr;`],
  ["variable and identifier assignment inference", `
    const arrow = (() => 1); var expression = function() {}; let next, end;
    next = end = () => 2;
    const proof = arrow.name === "arrow" && expression.name === "expression" &&
      next === end && next.name === "end" && (function named(){}).name === "named";`],
  ["anonymous values outside NamedEvaluation have own empty names", `
    let f; (f) = function() {};
    const o = {}; o.x = () => 1;
    const byComma = (0, function() {}), conditional = true ? (() => 0) : (() => 1);
    const proof = f.name === "" && o.x.name === "" && o.x.hasOwnProperty("name") &&
      byComma.name === "" && conditional.name === "" && [function(){}][0].name === "";`],
  ["object property names, concise methods and explicit overrides", `
    let count=0;
    const o = {simple:()=>0, "a b":function(){}, 0x10(){}, ["x"+(++count)](){},
      [""]:function(){}, ["other"]:function explicit(){}, ["__proto__"]:()=>1};
    const proof = count===1 && o.simple.name==="simple" && o["a b"].name==="a b" &&
      o[16].name==="16" && o.x1.name==="x1" && o[""].name==="" &&
      o.other.name==="explicit" && o["__proto__"].name==="__proto__";`],
  ["defaults infer only on the initializer path", `
    function choose(cb=()=>false){return cb.name;}
    const other = function original(){};
    const {source: renamed = function() {}} = {}, [fallback=()=>1, given=()=>0]=[,other];
    const proof = choose()==="cb" && choose(other)==="original" && renamed.name==="renamed" &&
      fallback.name==="fallback" && given.name==="original" && other.name==="original";`],
  ["computed names use the current key on each evaluation", `
    function make(key){return {[key]: function() {}}[key];}
    const a=make("first"), b=make("second");
    const proof=a!==b && a.name==="first" && b.name==="second";`],
  ["dynamic and bound functions", `
    const generated = Function("return 42;");
    function run(x){return x;}
    const bound=run.bind(null,4);
    const proof = generated.name==="anonymous" && bound.name==="bound run" &&
      bound.bind(null).name==="bound bound run" && bound()===4 &&
      (function(){}).bind(null).name==="bound ";`]
]) test(name, () => {
  expect(native(source)).toBe("true");
  const [done, after]=evaluateCode(source,nodeInitialExecutionContext);
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
});

for (const source of [
  'function read(){} const f=flag?read:function deny(){}; const name=f.name;',
  'const key=flag?"read":"deny"; const o={[key](){}}; const name=o[key].name;',
  'function pick(read=()=>1){return read.name;} const name=pick(flag?undefined:function deny(){});'
]) test("selected names retain correlation and uncertainty for "+source,()=>{
  const code=source+'const proof=flag?name==="read":name==="deny"; const unknown=name==="read";';
  for (const flag of [true,false]) expect(native("const flag="+flag+";"+code)).toBe("true");
  const [done,after]=evaluateCode(code,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
  expect(after.value.scope.unknown).toMatchObject({value:undefined});
});

test("metadata retains unsupported writes, deletion and flag changes",()=>{
  expect(() => evaluateCode('function run(){} run.name="x";',nodeInitialExecutionContext)).toThrow(/Unmodeled host property write/);
  expect(evaluateCode('function run(){} Object.keys(run);',nodeInitialExecutionContext)[0]).toMatchObject({kind:'unsupported'});
  for (const expression of ['delete run.name','Object.defineProperty(run,"name",{value:"x",writable:true})',
    'run.bind(null).name="x"']) {
    const [done]=evaluateCode("function run(){} "+expression+";",nodeInitialExecutionContext);
    expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  }
});

test("an unmodeled intrinsic name does not become an empty bound name",()=>{
  const source='const bind=Function.prototype.bind; const wrapped=bind.call(Function.prototype.call,null); wrapped.name;';
  const [done]=evaluateCode(source,nodeInitialExecutionContext);
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported",message:expect.stringMatching(/name/)});
});

test("conditional computed names retain key order and evaluate the following property once",()=>{
  const code=`
    let count=0;
    const k=flag?"left":"right";
    const o={first:1,[k]:function(){return this.last;},last:++count};
    const keys=Object.keys(o).join(",");
    const proof=count===1 && o[k]()===1 && o[k].name===k &&
      (flag ? keys==="first,left,last" : keys==="first,right,last");`;
  for (const flag of [true,false]) expect(native("const flag="+flag+";"+code)).toBe("true");
  const [done,after]=evaluateCode(code,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
});

test("an open computed key preserves its prefix and the known sibling",()=>{
  const source='let n=0; const o={[(n++,flag?"read":unknown)](){},last:++n}; const name=o.read.name;';
  const [done]=evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),unknown:ESString()}));
  if (!isForkedCompletion(done)) throw Error("Expected a conditional boundary");
  expect(done.consequent[1].value.scope.name).toMatchObject({value:"read"});
  expect(done.consequent[1].value.scope.n).toMatchObject({value:2});
  expect(done.alternate[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(done.alternate[1].value.scope.n).toMatchObject({value:1});
});

for(const source of [
  `function run(a,b=2){}
   const read=Object.getOwnPropertyDescriptor;
   const n=read(run,"name"),l=read(run,"length");
   const proof=n.value==="run" && l.value===1 && n.configurable && l.configurable &&
     !n.writable && !l.writable && !n.enumerable && !l.enumerable;`,
  `function run(){return 7;}
   const d=Object.getOwnPropertyDescriptor(run,"name");
   d.value="First";
   const same=Object.defineProperty(run,"name",d);
   d.value="Second";
   const next=Object.getOwnPropertyDescriptor(run,"name");
   Object.defineProperty(run,"name",{value:"Final"});
   const proof=run===same && run()===7 && next.value==="First" && run.name==="Final" &&
     !next.writable && !next.enumerable && next.configurable && run.bind(null).name==="bound Final";`,
  `function run(){}
   Object.defineProperty(run,"name",{value:"Other"});
   Object.defineProperty(run,"name",{enumerable:false});
   const proof=run.name==="Other";`
])test("native function metadata "+source.slice(0,40),()=>{
  expect(native(source)).toBe("true");
  const [done,after]=evaluateCode(source,nodeInitialExecutionContext);
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
});

test("a guarded function name change retains the other name and descriptor flags",()=>{
  const source=`
    function run(){}
    if(flag) Object.defineProperty(run,"name",{value:"Other"});
    const d=Object.getOwnPropertyDescriptor(run,"name");
    const proof=d.configurable && !d.writable && !d.enumerable && (flag ? d.value==="Other" : d.value==="run");
  `;
  for(const flag of [true,false])expect(native("const flag="+flag+";"+source)).toBe("true");
  const [done,after]=evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
});

for(const descriptor of ['{value:undefined}','{value:"x",configurable:false}','{enumerable:true}'])
  test("unsupported function metadata change "+descriptor+" retains sibling",()=>{
    const [done]=evaluateCode(`
      function run(){}
      if(flag)Object.defineProperty(run,"name",${descriptor});
      const proof=run.name==="run";
    `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
    if(!isForkedCompletion(done))throw Error("Expected a guarded stop");
    expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
  });

test("recursive key conversion during redefinition retains the skipped name",()=>{
  const [done]=evaluateCode(`
    function f(){}
    const key={toString(){return Object.defineProperty(f,key,{});}};
    if(flag) Object.defineProperty(f,key,{value:"Other"});
    const proof=f.name==="f";
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  if(!isForkedCompletion(done))throw Error("Expected a guarded stop");
  expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

for(const [field,allowed] of [["enumerable",false],["writable",false],["configurable",true]])
  test("symbolic "+field+" preserves compatible redefinition after field conversion",()=>{
    const source=`
      function f(){}
      const d={value:"After",${field}:flag};
      Object.defineProperty(f,"name",d);
      const proof=f.name==="After";
    `;
    const [done]=evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
    if(!isForkedCompletion(done))throw Error("Expected a conditional flag boundary");
    const valid=allowed?done.consequent:done.alternate;
    const invalid=allowed?done.alternate:done.consequent;
    expect(valid[1].value.scope.proof).toMatchObject({value:true});
    expect(invalid[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  });
