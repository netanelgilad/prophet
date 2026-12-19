import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESObject } from "../src/Object";
import { resolveBoolean } from "../src/symbolic";
import { Any, ESNumber, TESBoolean, Undefined } from "../src/types";
import { assertPinnedNode, compareModule, nodeModuleObservation, withModuleFixture } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
function run(source: string, inputs: Record<string, Any> = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, inputs));
}

for (const [title, source] of [
  ["metadata, strict receiver and nullish argument lists", `
    const apply=Function.prototype.apply;
    function f(){"use strict";return arguments.length===0 && this;}
    let caught=false;
    try{new apply();}catch(e){caught=e instanceof TypeError;}
    module.exports=caught && apply.name==="apply" && apply.length===2 && apply.prototype===undefined &&
      f.apply===apply && f.apply()===undefined && f.apply(null,undefined)===null && f.apply(7,null)===7;
  `],
  ["actual arguments forwarding and nested receiver binding", `
    const owner={base:5, run(a,b){return this.base+a+b;}};
    function forward(name){"use strict";return owner[name].apply(owner,Array.prototype.slice.call(arguments,1));}
    function strict(){"use strict";return owner.run.apply(owner,arguments);}
    const bound=owner.run.bind(owner,2);
    module.exports=forward("run",2,3)===10 && strict(3,4)===12 && bound.apply(null,[6])===13;
  `],
  ["length conversion once before reading inherited, missing and modified positions", `
    let trace="";
    const list=Object.create({0:3});
    list.length={valueOf(){trace+="v";list[2]=4;return "3.9";}};
    function f(a,b,c){"use strict";trace+="f";return arguments.length===3 && (1 in arguments) &&
      b===undefined && a===3 && c===4;}
    module.exports=f.apply(null,list) && trace==="vf";
  `],
  ["sparse arrays, inherited positions, missing and negative lengths", `
    const list=[,,3];
    Object.prototype[0]=4;
    function f(){"use strict";return arguments.length===3 && arguments[0]===4 &&
      (1 in arguments) && arguments[1]===undefined && arguments[2]===3;}
    function empty(){return arguments.length===0;}
    module.exports=f.apply(null,list) && empty.apply(null,{0:1}) && empty.apply(null,{length:-5});
  `],
  ["argument expression order, callability before length and guest exceptions", `
    let trace="",count=0;
    function mark(x){trace+=x;return x;}
    const list={length:{valueOf(){throw mark("v");}}};
    function f(){throw mark("f");}
    try{Function.prototype.apply.call({},mark("a"),list,mark("b"));}catch(e){if(e instanceof TypeError)count++;}
    try{f.apply(null,"");}catch(e){if(e instanceof TypeError)count++;}
    try{f.apply(null,false);}catch(e){if(e instanceof TypeError)count++;}
    try{f.apply(null,0);}catch(e){if(e instanceof TypeError)count++;}
    try{f.apply(null,list);}catch(e){if(e==="v")count++;}
    try{f.apply(null,[]);}catch(e){if(e==="f")count++;}
    module.exports=trace==="abvf" && count===6;
  `],
  ["known function length and inherited argument positions", `
    function list(x,y){}
    list[0]=3;
    function check(a,b){"use strict";return a===3 && b===undefined && arguments.length===2;}
    function one(){return arguments.length===1 && arguments[0]===undefined;}
    module.exports=check.apply(null,list) && one.apply(null,Array);
  `],
  ["array method invoked via apply preserves the receiver write", `
    const target=[1];
    module.exports=Array.prototype.push.apply(target,[2,3])===3 && target[1]===2 && target[2]===3;
  `],
  ["own and inherited apply replacements stay observable", `
    function f(){return 1;}
    function g(){return 2;}
    const intrinsic=f.apply;
    f.apply=function(){return this===f;};
    Function.prototype.apply=function(){return this===g;};
    module.exports=f.apply() && g.apply() && intrinsic.call(f,null,[])===1;
  `]
]) test("Function.prototype.apply "+title,()=>{
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

for(const source of [
  `const left={x:1},right={x:2};
   function f(n){this.x+=n;return this.x;}
   const result=f.apply(flag?left:right,flag?[7]:[9]);
   const uncertain=result===8;
   const proof=flag?uncertain && left.x===8 && right.x===2 : result===11 && right.x===11 && left.x===1;`,
  `let hit=0;
   function f(x,y){hit++;return x+y;}
   const list=[1,2];
   if(flag)list[1]=7;
   const value=f.apply(null,list);
   const uncertain=value===8;
   const proof=hit===1 && (flag?uncertain:value===3);`,
  `let uncertain=false,count=0;
   const list={length:{valueOf(){count++;return 1;}},0:4};
   function f(n){return n;}
   let result;
   try{result=Function.prototype.apply.call(flag?{}:f,null,list);}catch(e){uncertain=e instanceof TypeError;}
   const proof=flag?uncertain && count===0:!uncertain && count===1 && result===4;`
]) test("apply preserves branch correlations: "+source,()=>{
  for(const flag of [true,false])withModuleFixture("const flag="+flag+";"+source+"module.exports=proof;",filename=>{
    expect(nodeModuleObservation(filename)).toEqual({kind:"return",value:{type:"boolean",value:true}});
  });
  const [done,after]=run(source,{flag:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
  expect(resolveBoolean(after.value.scope.uncertain as TESBoolean,[])).toBeUndefined();
});

for(const [input,kind] of [["open","unsupported"],["4097","budget"]]) {
  test("apply retains conversion effects and a successful sibling beside length "+input,()=>{
    const [done]=run(`
      let trace="";
      function f(n){trace+="f";return n;}
      const list={length:{valueOf(){trace+="v";return flag?${input}:1;}},0:3};
      const result=f.apply(null,list);
    `,{flag:ESBoolean(),open:ESNumber()});
    if(!isForkedCompletion(done))throw Error("Expected a guarded stop");
    expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind});
    expect(done.consequent[1].value.scope.trace).toMatchObject({value:"v"});
    expect(done.alternate[1].value.scope.trace).toMatchObject({value:"vf"});
    expect(done.alternate[1].value.scope.result).toMatchObject({value:3});
  });
}

test("unknown indexed reads stop before invocation",()=>{
  const list=Object.assign(ESObject({length:ESNumber(1)}),{unknownProperties:"opaque index"});
  const [done,after]=run("let called=false;function f(){called=true;}f.apply(null,list);",{list});
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(after.value.scope.called).toMatchObject({value:false});
});

test("a callable argument list with unmodeled length never implies zero inputs",()=>{
  const [done]=run("function count(){return arguments.length;}count.apply(null,Function);");
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
});

test("an unclassified apply receiver cannot prove a catchable TypeError",()=>{
  const [done,after]=run(`
    let caught=false;
    try{Function.prototype.apply.call(opaque,null,[]);}catch(e){caught=e instanceof TypeError;}
  `,{opaque:{}});
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(after.value.scope.caught).toMatchObject({value:false});
});

for(const opaque of [{},{type:"function"}])test("unknown callability stops only its branch before list conversion",()=>{
  const [done]=run(`
    let trace="";
    const list={length:{valueOf(){trace+="v";return 1;}},0:4};
    function f(n){trace+="f";return n;}
    let result;
    try{result=Function.prototype.apply.call(flag?opaque:f,null,list);}catch(e){trace+="c";}
  `,{opaque,flag:ESBoolean()});
  if(!isForkedCompletion(done))throw Error("Expected an unresolved receiver and a callable sibling");
  expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(done.consequent[1].value.scope.trace).toMatchObject({value:""});
  expect(done.alternate[1].value.scope.trace).toMatchObject({value:"vf"});
  expect(done.alternate[1].value.scope.result).toMatchObject({value:4});
});

test("recursive intrinsic forwarding retains its budget stop, finite sibling and subsequent calls",()=>{
  const [done]=run(`
    const apply=Function.prototype.apply;
    const a=[apply];a[1]=a;
    function f(n){return n+1;}
    let result;
    try{result=flag?apply.apply(apply,a):apply.apply(f,[null,[5]]);}catch(e){result=0;}
  `,{flag:ESBoolean()});
  if(!isForkedCompletion(done))throw Error("Expected bounded recursion beside finite reentry");
  expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
  expect(done.consequent[1].value.scope.result).toBe(Undefined);
  expect(done.alternate[1].value.scope.result).toMatchObject({value:6});
  expect(compareModule(`
    const apply=Function.prototype.apply;
    function f(n){return n+1;}
    module.exports=apply.apply(f,[null,[5]])===6;
  `).loaded).toMatchObject({value:true});
});
