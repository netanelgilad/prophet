import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { Undefined } from "../src/types";
import { assertPinnedNode, compareModule, withModuleFixture, nodeModuleObservation } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
for (const [title, source] of [
  ["get-intrinsic pattern returns the shared thrower", `
    "use strict";
    const describe=Object.getOwnPropertyDescriptor;
    function probe(){
      try { arguments.callee;return false; }
      catch(e) { return e instanceof TypeError && describe(arguments,"callee").get; }
    }
    const a=probe(),b=probe(42),d=describe(arguments,"callee");
    module.exports=typeof a==="function" && a===b && b===d.get && a===d.set &&
      !d.enumerable && !d.configurable && !("value" in d) && !("writable" in d);
  `],
  ["accessors are present with fresh descriptors and immutable identity", `
    function strict(){ "use strict"; return arguments; }
    const args=strict(12), alias=args, first=Object.getOwnPropertyDescriptor(args,"callee");
    first.get=null; first.enumerable=true;
    alias[0]=4;alias.length=3;
    const d=Object.getOwnPropertyDescriptor(alias,"callee"), f=d.get;
    module.exports=("callee" in args) && args.hasOwnProperty("callee") &&
      Object.keys(d).join(",")==="get,set,enumerable,configurable" &&
      first!==d && d.get===d.set && !d.enumerable && f.length===0 && f.name==="" &&
      Object.getPrototypeOf(f)===Function.prototype && args[0]===4 && args.length===3;
  `],
  ["non-strict defaults have the same accessor before and after initialization", `
    function strict(){"use strict";return Object.getOwnPropertyDescriptor(arguments,"callee").set;}
    function f(x=Object.getOwnPropertyDescriptor(arguments,"callee").get){
      try { (()=>arguments.callee)(); } catch(e){return e instanceof TypeError && x===strict();}
    }
    let caught=false;
    function early(x=arguments.callee){return false;}
    try{early();}catch(e){caught=e instanceof TypeError;}
    module.exports=f() && caught;
  `],
  ["writes, detached calls and new preserve evaluation order", `
    "use strict";
    const a=arguments,t=Object.getOwnPropertyDescriptor(a,"callee").get;
    let i=0,n=0,first;
    try{a.callee(++i);}catch(e){if(e instanceof TypeError){n++;first=e;}}
    try{a.callee=++i;}catch(e){if(e!==first && e instanceof TypeError)n++;}
    try{t.call({},++i);}catch(e){if(e instanceof TypeError)n++;}
    try{t.apply(null,[]);}catch(e){if(e instanceof TypeError)n++;}
    try{new t(++i);}catch(e){if(e instanceof TypeError)n++;}
    module.exports=i===3 && n===5 && t===Object.getOwnPropertyDescriptor(a,"callee").set;
  `],
  ["a user data property remains ordinary", `
    function f(arguments){arguments.callee=8;return arguments.callee;}
    const a={callee:1};
    module.exports=f(a)===8 && Object.getOwnPropertyDescriptor(a,"callee").value===8;
  `]
]) test(title,()=>expect(compareModule(source).loaded).toMatchObject({value:true}));

test("symbolic key selection keeps TypeError and indexed value correlated",()=>{
  const [done,after]=evaluateCode(`
    function f(){"use strict";try{return arguments[flag?"callee":"0"];}catch(e){return e instanceof TypeError;}}
    const answer=f(42),proof=flag?answer===true:answer===42;
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
});

for (const expr of [
  "(function(){return arguments.callee;})()",
  "(function(x){return Object.getOwnPropertyDescriptor(arguments,'callee');})()",
  "(function(x){return arguments.callee;})(1)",
  "(function F(){function C(){} C.prototype=a;new C();})()", "Object.keys(a)", "Object.getOwnPropertyDescriptor(a,'length')",
  "delete a.callee", "Object.defineProperty(a,'callee',{value:42})",
  "t.name='other'", "t.call=3", "t.extra=1", "t.caller"
]) test("unsupported callee boundary preserves sibling for "+expr,()=>{
  const [done]=evaluateCode(`
    function strict(){ "use strict";return arguments; }
    const a=strict(),t=Object.getOwnPropertyDescriptor(a,"callee").get;
    let n=0;
    if(flag){try{ ${expr}; }catch(e){n=1;} n=2;}
    const proof=n===0 && typeof t==="function";
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  if(!isForkedCompletion(done))throw Error("Expected unsupported sibling");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.consequent[1].value.scope.n).toMatchObject({value:0});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("a sloppy write to unmapped callee stops after the right hand side on the affected branch",()=>{
  const source=`
    function strictArgs(){"use strict";return arguments;}
    const obj=strictArgs();
    let n=0;
    if(flag){try{obj.callee=++n;}catch(e){if(e instanceof TypeError)n++;}}
    else n=3;
  `;
  // Pinned V8 silently ignores this sloppy write even though the descriptor
  // exposes the realm's throwing setter. Do not infer either outcome.
  withModuleFixture("const flag=true;"+source+"module.exports=n===1;",path=>{
    expect(nodeModuleObservation(path)).toMatchObject({kind:"return",value:{type:"boolean",value:true}});
  });
  expect(compareModule('"use strict"; const flag=true;'+source+"module.exports=n===2;").loaded)
    .toMatchObject({value:true});
  const [done]=evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  if(!isForkedCompletion(done))throw Error("Expected an explicit sloppy callee write boundary");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.consequent[1].value.scope.n).toMatchObject({value:1});
  expect(done.alternate[1].value.scope.n).toMatchObject({value:3});
});
