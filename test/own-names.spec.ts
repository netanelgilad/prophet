import { Array as ESArray } from "../src/array/Array";
import { createCommonJSLoader, evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { createEventEmitterModel } from "../src/node/events";
import { opaqueReference } from "../src/execution-context/opaque-reference";
import { ExecutionContext } from "../src/execution-context/ExecutionContext";
import { hasExecutionBoundary } from "../src";
import { ESObject } from "../src/Object";
import { ESString } from "../src/string/String";
import { resolveBoolean } from "../src/symbolic";
import { Any, ESNumber, TESBoolean } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

for (const [name, source] of [
  ["fresh ordered snapshots include hidden fields and never call a getter", `
    const inherited={parent:1},o=Object.create(inherited);
    let reads=0;
    o.z=1;
    Object.defineProperty(o,"hidden",{value:2});
    Object.defineProperty(o,"lazy",{enumerable:true,get(){reads++;throw 42;}});
    Object.defineProperty(o,"7",{value:1});
    o["1"]=4;
    o["01"]=5;
    o["4294967295"]=6;
    const a=Object.getOwnPropertyNames(o),b=Object.getOwnPropertyNames(o);
    a[0]="changed";delete o.z;o.z=9;
    module.exports=reads===0&&a!==b&&b.join(",")==="1,7,z,hidden,lazy,01,4294967295"&&
      Object.getOwnPropertyNames(o).join(",")==="1,7,hidden,lazy,01,4294967295,z"&&
      Object.keys(o).join(",")==="1,lazy,01,4294967295,z";
  `],
  ["null-prototype data named like intrinsics", `
    const o=Object.create(null);
    o.__proto__=1;o.constructor=2;o.hasOwnProperty=3;o[""]=4;
    module.exports=Object.getOwnPropertyNames(o).join("/") === "__proto__/constructor/hasOwnProperty/";
  `],
  ["standard metadata, alias, call and non-construction", `
    const names=Object.getOwnPropertyNames;
    let caught=false;
    try{new names({});}catch(e){caught=e instanceof TypeError;}
    module.exports=caught&&typeof names==="function"&&names.length===1&&names.name==="getOwnPropertyNames"&&
      names.prototype===undefined&&names.call(null,{q:1})[0]==="q"&&Object.getOwnPropertyNames===names;
  `],
  ["nullish rejection and primitive string code units", `
    const names=Object.getOwnPropertyNames;
    let n=0;
    try{names();}catch(e){if(e instanceof TypeError)n++;}
    try{names(null);}catch(e){if(e instanceof TypeError)n++;}
    module.exports=n===2&&names(false).length===0&&names(4).length===0&&
      names("").join(",")==="length"&&names("a😀").join(",")==="0,1,2,length";
  `],
  ["the ordinary child need not expose its partial ancestor",`
    const child=Object.create(Error.prototype);
    Object.defineProperty(child,"own",{value:true});
    module.exports=Object.getOwnPropertyNames(child).join(",")==="own";
  `],
  ["normal assignment replaces the writable Object method",`
    const prior=Object.getOwnPropertyNames;
    Object.getOwnPropertyNames=function(o){return this===Object&&o===1;};
    module.exports=Object.getOwnPropertyNames(1)&&prior({x:1})[0]==="x";
  `]
])test("Object.getOwnPropertyNames "+name,()=>{
  expect((compareModule(source).loaded as any).value).toBe(true);
});

test("ordered names follow a joined choice of presence, re-insertion, and visibility",()=>{
  const source=`
    const o={a:1,b:2};
    if(flag){delete o.a;o.a=4;Object.defineProperty(o,"extra",{value:3});}
    else o[5]=6;
    Object.defineProperty(o,"last",{enumerable:flag,get(){throw 42;}});
    const keys=Object.getOwnPropertyNames(o);
    const first=keys[0]==="b";
    const proof=flag?first&&keys.join(",")==="b,a,extra,last":!first&&keys.join(",")==="5,a,b,last";
  `;
  for(const flag of [true,false])expect((compareModule("const flag="+flag+";"+source+"module.exports=proof;").loaded as any).value).toBe(true);
  const [result,current]=evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect((result as any).type).toBe("undefined");
  expect((current.value.scope.proof as any).value).toBe(true);
  expect(resolveBoolean(current.value.scope.first as TESBoolean)).toBeUndefined();
});

test("large known tables are iterated without recursive descent",()=>{
  const properties: Record<string,Any>={};
  for(let i=0;i<4096;i++)properties["field"+i]=ESNumber(i);
  const [result,current]=evaluateCode(`
    const list=Object.getOwnPropertyNames(source);
    const proof=list.length===4096&&list[0]==="field0"&&list[4095]==="field4095";
  `,setVariablesInScope(nodeInitialExecutionContext,{source:ESObject(properties)}));
  expect((result as any).type).toBe("undefined");
  expect((current.value.scope.proof as any).value).toBe(true);
});

const partial=Object.assign(ESObject({known:ESNumber(1)}),{unknownProperties:"host"});
const incomplete: [string,Any][]=[
  ["partial",partial],["opaque",opaqueReference(ESObject())],["unclassified",{}],
  ["open string",ESString()],["incomplete descriptor",ESObject(undefined,"unmodeled")],
  ["custom read",Object.assign(ESObject(),{propertyAccess:{read(){throw Error("unexpected read");}}})]
];
for(const [label,target] of incomplete)test("incomplete names retain the ordinary sibling: "+label,()=>{
  const [done]=evaluateCode(`
    const target=flag?input:{valid:1};
    const names=Object.getOwnPropertyNames(target);
    const proof=names[0]==="valid"&&names.length===1;
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),input:target}));
  if(!isForkedCompletion(done))throw Error("Expected a guarded target");
  expect((done.consequent[0] as any).kind).toBe("unsupported");
  expect((done.alternate[1].value.scope.proof as any).value).toBe(true);
});

for(const op of [
  "Object.getOwnPropertyNames(Object.prototype)", "Object.getOwnPropertyNames(function(){})",
  "Object.getOwnPropertyNames(Object)", "Object.getOwnPropertyNames(F.prototype)",
  "Object.getOwnPropertyNames.name=1", "Object.getOwnPropertyNames.length=2"
])test("partial intrinsic names stay guarded: "+op,()=>{
  const [result]=evaluateCode("function F(){}if(flag){"+op+";}else{Object.getOwnPropertyNames({x:1});}",
    setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  if(!isForkedCompletion(result))throw Error("Expected an unsupported intrinsic");
  expect((result.consequent[0] as any).kind).toBe("unsupported");
  expect((result.alternate[0] as any).type).toBe("undefined");
});

test("the presence domain is bounded and no key is manufactured from a missing slot",()=>{
  const fields: Record<string,Any>={}, presence: Record<string,TESBoolean>={};
  for(let i=0;i<9;i++){fields["x"+i]=ESNumber(i);presence["x"+i]=ESBoolean();}
  const target=ESObject(fields);
  const initial=ExecutionContext({...nodeInitialExecutionContext.value,heap:new Map([[target,{properties:fields,presence}]])});
  const [done]=evaluateCode("Object.getOwnPropertyNames(target);",setVariablesInScope(initial,{target}));
  expect(hasExecutionBoundary(done)).toBe(true);
  const broken=ExecutionContext({...nodeInitialExecutionContext.value,heap:new Map([[target,{
    properties:fields,presence:{absent:ESBoolean(true)}
  }]])});
  const [stop]=evaluateCode("Object.getOwnPropertyNames(target);",setVariablesInScope(broken,{target}));
  expect((stop as any).kind).toBe("unsupported");
});

test("ordinary array snapshots retain holes, length and later names in their native order",()=>{
  const source=`
    const a=[];a.tag=4;a[5]=1;a[2]=3;
    module.exports=Object.getOwnPropertyNames(a).join(",")==="2,5,length,tag"&&
      Object.keys(a).join(",")==="2,5,tag";
  `;
  expect((compareModule(source).loaded as any).value).toBe(true);
});

test("malformed orders and host accessors do not supply ordinary own names",()=>{
  const source=ESObject({a:ESNumber(1)});
  const order: any={kind:"choice",condition:ESBoolean(true)};
  order.consequent=order;order.alternate=order;
  for(const keyOrder of [order,{kind:"keys",keys:[]},{kind:"keys",keys:["a","a"]},{kind:"keys",keys:["missing"]}]){
    const initial=ExecutionContext({...nodeInitialExecutionContext.value,heap:new Map([[source,{
      properties:source.properties,keyOrder
    }]])});
    const [done]=evaluateCode("Object.getOwnPropertyNames(source);",setVariablesInScope(initial,{source}));
    expect((done as any).kind).toBe(keyOrder===order?"budget":"unsupported");
  }
  let read=false;
  const raw=ESObject();
  Object.defineProperty(raw.properties,"x",{enumerable:true,get(){read=true;throw Error("host getter");}});
  const [stop]=evaluateCode("Object.getOwnPropertyNames(raw);",setVariablesInScope(nodeInitialExecutionContext,{raw}));
  expect((stop as any).kind).toBe("unsupported");
  expect(read).toBe(false);
});

test("a partial EventEmitter prototype never exposes just the modeled methods",()=>{
  const [result]=createCommonJSLoader({"/app/test.cjs":`
    const E=require("events");
    if(Math.random()<0.5)Object.getOwnPropertyNames(E.prototype);
    else module.exports=Object.getOwnPropertyNames({ok:1})[0]==="ok";
  `},{builtins:{events:createEventEmitterModel().module}}).load("/app/test.cjs",nodeInitialExecutionContext);
  if(!isForkedCompletion(result))throw Error("Expected an unsupported host prototype");
  expect((result.consequent[0] as any).kind).toBe("unsupported");
  expect((result.alternate[0] as any).value).toBe(true);
});

test("open character contents and oversized string snapshots are distinct limits",()=>{
  const [result]=evaluateCode("Object.getOwnPropertyNames(input);",
    setVariablesInScope(nodeInitialExecutionContext,{input:ESString("x".repeat(65536))}));
  expect((result as any).kind).toBe("budget");
});

test("a supplied cyclic condition cannot escape through the key order or presence solver",()=>{
  const source=ESObject({x:ESNumber(1)});
  const condition:any=ESBoolean();
  condition.expression={kind:"not",operand:condition};
  const leaf={kind:"keys",keys:["x"]};
  for(const override of [{presence:{x:condition}},{keyOrder:{kind:"choice",condition,consequent:leaf,alternate:leaf}}]){
    const ctx=ExecutionContext({...nodeInitialExecutionContext.value,heap:new Map([[source,{
      properties:source.properties,...override
    } as any]])});
    const [done]=evaluateCode("Object.getOwnPropertyNames(source);",setVariablesInScope(ctx,{source}));
    expect(hasExecutionBoundary(done)).toBe(true);
  }
});

for (const array of [false,true]) {
  for (const problem of ["property getter","presence getter","hidden host field","bad order","number presence"]) {
    test("unverified "+(array?"array":"object")+" metadata: "+problem,()=>{
      const target=array?ESArray([]):ESObject();
      let reads=0;
      const properties:any=array?{length:ESNumber(0),x:ESNumber(1)}:{x:ESNumber(1)};
      const presence:any={};
      const keyOrder={kind:problem==="bad order"?"bad":"keys",keys:Object.keys(properties)};
      function trap(){reads++;throw Error("must not execute host getters");}
      if(problem==="property getter")Object.defineProperty(properties,array?"length":"x",{get:trap,enumerable:true});
      if(problem==="presence getter")Object.defineProperty(presence,"x",{get:trap,enumerable:true});
      if(problem==="hidden host field")Object.defineProperty(properties,"hidden",{value:ESNumber(3)});
      if(problem==="number presence")presence.x=ESNumber(1);
      const ctx=ExecutionContext({...nodeInitialExecutionContext.value,heap:new Map([[target,{
        properties,presence,keyOrder,...array&&{elements:[]}
      } as any]])});
      const [done]=evaluateCode("Object.getOwnPropertyNames(target);",setVariablesInScope(ctx,{target}));
      expect(reads).toBe(0);
      expect((done as any).kind).toBe("unsupported");
    });
  }
}
