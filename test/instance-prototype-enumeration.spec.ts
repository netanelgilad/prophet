import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { runFile } from "../src/cli/runtime";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { assertPinnedNode, compareModule, nodeModuleObservation, withModuleGraphFixture } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

for (const operation of [
  "Object.keys(p);",
  "const copy={...p};",
  "for(const k in p){mark=3;}",
  "for(const k in instance){mark=4;}",
  "p.constructor=null;C.prototype={};Object.keys(p);"
]) test("incomplete instance prototype enumeration preserves the other path " + operation, () => {
  const source = `
    function C(){}
    const p=C.prototype;
    p.inherited=1;
    const instance=new C();
    instance.own=2;
    let mark=0;
    if(flag){
      mark=1;
      try{${operation}}catch(e){mark=8;}
      mark=9;
    }else mark=2;
  `;
  const [done] = evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, {flag:ESBoolean()}));
  if (!isForkedCompletion(done)) throw Error("Expected two outcomes");
  expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported",
    message:expect.stringContaining("Own property enumeration")});
  expect(done.consequent[1].value.scope.mark).toMatchObject({value:1});
  expect(done.alternate[1].value.scope.mark).toMatchObject({value:2});
});

test("ordinary replacements and instance own keys remain independent of the original prototype", () => {
  const source = `
    function C(){}
    C.prototype.inherited=1;
    const instance=new C();
    instance.own=2;
    C.prototype={constructor:C, custom:3};
    module.exports=Object.keys(C.prototype).join()==="constructor,custom" &&
      Object.keys(instance).join()==="own" && instance.inherited===1;
  `;
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

test("stream inheritance keeps an unresolved enumeration beside a completed CLI path", () => {
  const source = `
    const S=require("node:stream");
    function C(){}
    require("util").inherits(C,S);
    C.prototype.extra=1;
    if(Math.random()<0.5){
      module.exports=Object.keys(C.prototype).join()==="extra";
    }else module.exports=42;
  `;
  // Both concrete selections have defined native behavior.
  for(const [selection,expected] of [["0",true],["1",42]] as [string,boolean|number][]){
    withModuleGraphFixture({"entry.cjs":source.replace("Math.random()",selection)},(_,directory)=>{
      expect(nodeModuleObservation(directory+"/entry.cjs")).toEqual({kind:"return",
        value:expected===true?{type:"boolean",value:true}:{type:"number",value:"42"}});
    });
  }
  withModuleGraphFixture({"entry.cjs":source},(_,directory)=>{
    const result=runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:100000},directory);
    if(!isForkedCompletion(result.completion))throw Error("Expected a retained alternative: "+result.diagnostic);
    expect(result.completion.consequent[0]).toMatchObject({kind:"unsupported",
      message:expect.stringContaining("Own property enumeration")});
    expect(result.completion.alternate[0]).toMatchObject({value:42});
  });
});

test("an unresolved selected receiver leaves the ordinary receiver usable", () => {
  const [done] = evaluateCode(`
    function C(){}
    const p=C.prototype;
    p.x=1;
    let calls=0;
    function choose(){calls++;return flag?p:{constructor:C};}
    const proof=Object.keys(choose()).join()==="constructor" && calls===1;
  `, setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  if(!isForkedCompletion(done))throw Error("Expected two outcomes");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.consequent[1].value.scope.calls).toMatchObject({value:1});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});
