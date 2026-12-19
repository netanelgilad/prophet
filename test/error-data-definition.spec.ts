import { dirname } from "path";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { runFile } from "../src/cli/runtime";
import { createError } from "../src/error/Error";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { dataAttributes, getProperties } from "../src/execution-context/Heap";
import { opaqueReference, registerOpaqueStrings } from "../src/execution-context/opaque-reference";
import { ESObject } from "../src/Object";
import { assume, resolveBoolean } from "../src/symbolic";
import { Any, Undefined, WithProperties } from "../src/types";
import { assertPinnedNode, compareModule, nodeModuleObservation, withModuleFixture } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

const define = "const define=Object.defineProperty;";
const definitions = `
  function ClientError(){}
  ClientError.prototype=Object.create(Error.prototype);
  Object.setPrototypeOf(e,ClientError.prototype);
  const first=define(e,"message",{enumerable:true,configurable:true,value:"changed",writable:true});
  const second=define(e,"name",{enumerable:false,configurable:true,value:"BadRequestError",writable:true});
`;
for(const [title,source] of [
  ["native constructor after a prototype change", `
    const e=new Error("bad");
    ${definitions}
    module.exports=e===first && e===second && e instanceof ClientError && e instanceof Error &&
      e.toString()==="BadRequestError: changed" && e.hasOwnProperty("name");
  `],
  ["omitted fields and explicit undefined", `
    const e=TypeError("original");
    const key={toString(){e.message="updated";return "message";}};
    define(e,key,{enumerable:true});
    const kept=e.message==="updated";
    define(e,"message",{});
    const next=e.message==="updated";
    define(e,"message",{value:undefined});
    module.exports=kept && next && e.message===undefined && e.hasOwnProperty("message");
  `],
  ["inherited fields, absent own name and repeated assignment", `
    const e=Error(),d=Object.create({writable:true,configurable:true,value:"A"});
    define(e,"name",d);
    define(e,"name",{enumerable:true});
    const first=e.name;
    e.name="B";
    define(e,"message",{writable:true,configurable:true});
    module.exports=first==="A" && e.name==="B" && e.message===undefined && e.hasOwnProperty("message");
  `],
  ["key effects and descriptor type errors", `
    const e=Error("before");
    let n=0;
    try{define(e,{toString(){n++;throw 3;}},{value:1});}catch(err){n+=err;}
    try{define(e,"message",null);}catch(err){if(err instanceof TypeError)n++;}
    module.exports=n===5 && e.message==="before";
  `]
]) test("Error data definitions "+title,()=>{
  expect(compareModule(define+source).loaded).toMatchObject({value:true});
});

function run(source:string,values:Record<string,Any>={}){
  return evaluateCode(define+source,setVariablesInScope(nodeInitialExecutionContext,values));
}

test("a conditional message redefinition preserves distinct visibility through another definition",()=>{
  const code=`
    const e=new Error("first");
    if(flag)define(e,"message",{enumerable:true});
    define(e,"message",{value:"second"});
  `;
  for(const flag of [true,false]){
    withModuleFixture(define+"const flag="+flag+";"+code+`
      const d=Object.getOwnPropertyDescriptor(e,"message");
      module.exports=d.enumerable===flag && d.writable && d.configurable && d.value==="second";
    `,file=>expect(nodeModuleObservation(file)).toMatchObject({kind:"return",value:{value:true}}));
  }
  const flag=ESBoolean();
  const [done,ctx]=run(code,{flag});
  expect(done===Undefined).toBe(true);
  const e=ctx.value.scope.e as WithProperties;
  const d=dataAttributes(e,ctx)!.get("message")!;
  expect(getProperties(e,ctx).message).toMatchObject({value:"second"});
  expect(d.writable).toMatchObject({value:true});
  expect(d.configurable).toMatchObject({value:true});
  expect(resolveBoolean(d.enumerable)).toBeUndefined();
  for(const expected of [false,true]) expect(resolveBoolean(d.enumerable,assume([],flag,expected))).toBe(expected);
});

test("filtered stack and prototype persist across both descriptor definitions and recapture",()=>{
  const source=define+`
    let calls=0;
    Error.prepareStackTrace=function(){calls++;throw 1;};
    function outer(){}
    const e=Error("before");
    Error.captureStackTrace(e,outer);
    ${definitions}
    Error.captureStackTrace(e,outer);
    module.exports={e,ok:calls===0 && e instanceof ClientError && e.message==="changed" && e.name==="BadRequestError"};
  `;
  withModuleFixture(source,file=>{
    const result=runFile({script:file,args:[],runtime:"node@24.21.0",maxSteps:100000},dirname(file));
    expect(result.status).toBe("evaluated");
    const {e,ok}=getProperties(result.completion as WithProperties,result.current);
    expect(ok).toMatchObject({value:true});
    const table=dataAttributes(e as WithProperties,result.current)!;
    for(const key of ["message","name"]){
      expect(table.get(key)).toMatchObject({writable:{value:true},configurable:{value:true},enumerable:{value:key==="message"}});
    }
    expect(getProperties(e as WithProperties,result.current).stack).toMatchObject({type:"filtered-stack-accessor"});
  });
});

for(const expression of [
  'define(e,"stack",{value:"bad",writable:true,configurable:true})',
  'define(e,"code",{value:1,writable:true,configurable:true})',
  'define(e,"message",{get(){return 1;}})',
  'define(e,"message",{configurable:false})','define(e,"message",{writable:false})',
  'define(e,"name",{value:"x"})','define(Error.prototype,"message",{value:1})',
  'define(host,"message",{writable:true,configurable:true,value:1})',
  'define(e,"message",opaque)','define(e,"message",inherited)',
  'define(e,"message",{enumerable:unknown})'
])test("guarded Error definition "+expression,()=>{
  const opaque=opaqueReference(ESObject());
  const [done]=run(`
    const e=new Error("A");
    if(flag){try{${expression};}catch(err){}}
    else define(e,"message",{value:"B"});
    const proof=e.message==="B";
  `,{flag:ESBoolean(),host:createError("Error"),opaque,inherited:Object.assign(ESObject(),{prototype:opaque}),unknown:{}});
  if(!isForkedCompletion(done))throw Error("Expected unsupported definition");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("a conditional constructor message can be redefined through the joined Error alias",()=>{
  const code=`
    const e=new Error(flag?"left":"right");
    const alias=define(e,"message",{enumerable:true});
    const proof=e===alias && (flag?e.message==="left":e.message==="right");
  `;
  for(const flag of [true,false]) expect(compareModule(define+"const flag="+flag+";"+code+"module.exports=proof;").loaded)
    .toMatchObject({value:true});
  const [done,ctx]=run(code,{flag:ESBoolean()});
  expect(done===Undefined).toBe(true);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

for(const field of ["writable","configurable"])test("only the supported "+field+" branch mutates the Error",()=>{
  const [done]=run(`
    const e=Error("before");
    define(e,"message",{value:"after",${field}:flag});
    const proof=e.message==="after";
  `,{flag:ESBoolean()});
  if(!isForkedCompletion(done))throw Error("Expected a conditional descriptor boundary");
  expect(done.consequent[1].value.scope.proof).toMatchObject({value:true});
  expect(done.alternate[0]).toMatchObject({kind:"unsupported"});
  const ctx=done.alternate[1];
  expect(getProperties(ctx.value.scope.e as WithProperties,ctx).message).toMatchObject({value:"before"});
});

test("the absent branch cannot inherit descriptor flags from an assigned name",()=>{
  const [done]=run(`
    const e=Error();
    if(flag)e.name="added";
    define(e,"name",{value:"final"});
    const proof=e.name==="final";
  `,{flag:ESBoolean()});
  if(!isForkedCompletion(done))throw Error("Expected an absent-property boundary");
  expect(done.consequent[1].value.scope.proof).toMatchObject({value:true});
  expect(done.alternate[0]).toMatchObject({kind:"unsupported"});
});

for(const input of ["opaque","inherited","uncertainMethod","uncertainFallback"]) {
  test("Error definition leaves the target untouched for a key with "+input,()=>{
    const opaque=opaqueReference(ESObject());
    registerOpaqueStrings(opaque,opaque.properties);
    const inherited=Object.assign(ESObject(),{prototype:opaque});
    const [done]=run(`
      const e=Error("before");
      let n=0;
      opaque.toString=function(){n++;return "message";};
      inherited.toString=opaque.toString;
      const uncertainMethod={toString:unknown,valueOf(){n++;return "message";}};
      const uncertainFallback={toString(){n++;return this;},valueOf:unknown};
      define(e,flag?${input}:"message",{value:"after"});
      const proof=e.message==="after" && n===0;
    `,{opaque,inherited,flag:ESBoolean(),unknown:{}});
    if(!isForkedCompletion(done))throw Error("Expected guarded key conversion");
    expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
    const stopped=done.consequent[1];
    expect(stopped.value.scope.n).toMatchObject({value:input==="uncertainFallback"?1:0});
    expect(getProperties(stopped.value.scope.e as WithProperties,stopped).message).toMatchObject({value:"before"});
    expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
  });
}
