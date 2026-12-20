import { dirname } from "path";
import { runFile } from "../src/cli/runtime";
import { opaqueReference } from "../src/execution-context/opaque-reference";
import { createHash } from "crypto";
import { readFileSync } from "fs";
import { resolve } from "path";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESObject } from "../src/Object";
import { ESString } from "../src/string/String";
import { resolveBoolean } from "../src/symbolic";
import { Any, ESNumber, TESBoolean, Undefined } from "../src/types";
import { assertPinnedNode, compareModule, compareModuleGraph, nodeModuleObservation, withModuleFixture } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
function run(source: string, inputs: Record<string, Any> = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, inputs));
}

for (const [title, body] of [
  ["identity, feature detection, call and nonconstruction", `
    const set=Object.setPrototypeOf;
    const x={};
    let caught=false;
    try{new set(x,Object.prototype);}catch(e){caught=e instanceof TypeError;}
    Object.setPrototypeOf=()=>9;
    module.exports=typeof set==="function" && set.name==="setPrototypeOf" && set.length===2 &&
      set.prototype===undefined && caught && set.call(false,x,Object.prototype)===x &&
      Object.setPrototypeOf()===9;
  `],
  ["invalid target or prototype rejects after argument evaluation", `
    const set=Object.setPrototypeOf;
    let count=0,trace="";
    function note(value){trace+=value;return value;}
    try {set();}catch(e){if(e instanceof TypeError)count++;}
    try {set(null,note("p"),note("e"));}catch(e){if(e instanceof TypeError)count++;}
    try {set(undefined,{});}catch(e){if(e instanceof TypeError)count++;}
    try {set(false,true);}catch(e){if(e instanceof TypeError)count++;}
    try {set({});}catch(e){if(e instanceof TypeError)count++;}
    try {set({},2);}catch(e){if(e instanceof TypeError)count++;}
    module.exports=count===6 && trace==="pe";
  `],
  ["returns primitive targets without conversion", `
    const set=Object.setPrototypeOf;
    const p={toString(){throw 7;},valueOf(){throw 8;}};
    module.exports=set("x",p)==="x" && set(false,[])===false &&
      set(27,null)===27 && set(true,function(){})===true;
  `],
  ["unchanged internal links and visible prototype-named properties", `
    const parent={n:2},x=Object.create(parent),d=Object.create(null);
    x.prototype=null; d.__proto__=parent;
    const set=Object.setPrototypeOf;
    const alias=set(x,parent);
    parent.n=4;
    module.exports=alias===x && alias.n===4 && alias.prototype===null &&
      set(d,null)===d && d.__proto__===parent && !("n" in d) &&
      set(Object.prototype,null)===Object.prototype;
  `],
  ["cycles and the immutable Object prototype throw without changing state", `
    const x=Object.create(null), child=Object.create(x), grand=Object.create(child);
    let count=0;
    try{Object.setPrototypeOf(x,x);}catch(e){if(e instanceof TypeError)count++;}
    try{Object.setPrototypeOf(x,grand);}catch(e){if(e instanceof TypeError)count++;}
    try{Object.setPrototypeOf(Object.prototype,{});}catch(e){if(e instanceof TypeError)count++;}
    x.answer=7;
    module.exports=count===3 && grand.answer===7 && !(x instanceof Object) && !("answer" in {});
  `]
])test("Object.setPrototypeOf "+title,()=>{
  expect(compareModule(body).loaded).toMatchObject({value:true});
});

for(const source of [
  `const base={},target=Object.create(base),child=Object.create(target);
   let result,caught=false;
   try{result=Object.setPrototypeOf(target,flag?child:base);}catch(e){caught=e instanceof TypeError;}
   const proof=flag?caught && result===undefined : !caught && result===target;`,
  `let result,caught=false;
   try{result=Object.setPrototypeOf(flag?null:5,null);}catch(e){caught=e instanceof TypeError;}
   const proof=flag?caught && result===undefined : !caught && result===5;`
])test("Object.setPrototypeOf preserves correlated throw and identity: "+source,()=>{
  for(const flag of [true,false])withModuleFixture("const flag="+flag+";"+source+"module.exports=proof;",filename=>{
    expect(nodeModuleObservation(filename)).toEqual({kind:"return",value:{type:"boolean",value:true}});
  });
  const [done,after]=run(source,{flag:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
  expect(resolveBoolean(after.value.scope.caught as TESBoolean,[])).toBeUndefined();
});

test("unknown primitive targets retain their identity",()=>{
  for(const value of [ESNumber(),ESString(),ESBoolean()]){
    const [done,ctx]=run("const result=Object.setPrototypeOf(input,null);",{input:value});
    expect(done).toBe(Undefined);
    expect(ctx.value.scope.result).toBe(value);
  }
});

for(const args of ["target,flag?[]:Object.prototype","flag?opaque:target,Object.prototype",
  "flag?[]:target,Object.prototype","flag?function(){}:5,null","target,flag?opaque:Object.prototype"]) {
  test("Object.setPrototypeOf retains the normal path beside "+args,()=>{
    const target=ESObject();
    const [done]=run(`
      let marker="before";
      const selected=Object.setPrototypeOf(${args});
      marker="after";
      const proof=selected===target||selected===5;
    `,{flag:ESBoolean(),target,opaque:ESObject(undefined,"unmodeled")});
    if(!isForkedCompletion(done))throw Error("Expected a guarded stop");
    expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    expect(done.consequent[1].value.scope.marker).toMatchObject({value:"before"});
    expect(done.alternate[1].value.scope.marker).toMatchObject({value:"after"});
    expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
    expect(target.prototype).toBeUndefined();
  });
}

test("a deep proposed chain stops at a bounded walk",()=>{
  let parent=ESObject();
  for(let i=0;i<128;i++)parent=Object.assign(ESObject(),{prototype:parent});
  const [done]=run("Object.setPrototypeOf({},parent);",{parent});
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
});

test("setprototypeof 1.2.0 selects the actual intrinsic instead of its fallback",()=>{
  const files: Record<string,string> = {
    "entry.cjs":`
      const set=require("setprototypeof");
      const dict=Object.create(null),parent={live:3};
      module.exports=set===Object.setPrototypeOf && set(dict,null)===dict && set(dict,parent)===dict && dict.live===3;
    `
  };
  for (const [file,digest] of [
    ["node_modules/setprototypeof/package.json", "5b39ddf23d2c12a751cb4af2ce12dd5c87314350be7526fff69b4a3ff2a2d538"],
    ["node_modules/setprototypeof/index.js", "3e3495ca7ae72a7f0ca459f47dd3d97ae3a48fa4b1a669a31672be778cc97a5f"]
  ]) {
    const content=readFileSync(resolve(__dirname,"..",file));
    expect(createHash("sha256").update(content).digest("hex")).toBe(digest);
    files[file]=content.toString("utf8");
  }
  expect(compareModuleGraph(files).loaded).toMatchObject({value:true});
});

test("an unsupported function prototype change never returns a false success",()=>{
  const source=`
    const set=Object.setPrototypeOf;
    function f(){}
    const p={};
    set(f,p);
    const continued=true;
  `;
  const [done]=run(source);
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
});

for(const source of [
  `function HttpError(){}
    HttpError.prototype=Object.create(Error.prototype);
    HttpError.prototype.status=415;
    const err=new Error("bad"), alias=err;
    const returned=Object.setPrototypeOf(err,HttpError.prototype);
    err.detail=true;
    module.exports=returned===err && alias.status===415 && err.message==="bad" &&
      alias.detail && err instanceof HttpError && err instanceof Error &&
      Object.getPrototypeOf(err)===HttpError.prototype && err.toString()==="Error: bad";`,
  `const err=new TypeError("bad");
    const prior=Object.getPrototypeOf(err);
    Object.setPrototypeOf(err,null);
    const detached=!(err instanceof Error) && err.message==="bad" &&
      Reflect.getPrototypeOf(err)===null && !("name" in err);
    Object.setPrototypeOf(err,prior);
    module.exports=detached && err instanceof TypeError && err.name==="TypeError";`,
  `const err=new Error("bad"),child=Object.create(err);
    let caught=0;
    try{Object.setPrototypeOf(err,err);}catch(e){if(e instanceof TypeError)caught++;}
    try{Object.setPrototypeOf(err,child);}catch(e){if(e instanceof TypeError)caught++;}
    module.exports=caught===2 && Object.getPrototypeOf(err)===Error.prototype;`
])test("native Error prototype links retain identity "+source.slice(0,32),()=>{
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

test("an Error link is path-local and survives later alias writes",()=>{
  const source=`
    const e=new Error("x"),alias=e,parent={status:404};
    if(flag)Object.setPrototypeOf(alias,parent);
    e.code=2;
    const proof=alias.code===2 && e.message==="x" &&
      (flag ? alias.status===404 && Object.getPrototypeOf(e)===parent && !(e instanceof Error)
       : e.status===undefined && Reflect.getPrototypeOf(e)===Error.prototype && e instanceof Error);
  `;
  for(const flag of [true,false])expect(compareModule("const flag="+flag+";"+source+"module.exports=proof;").loaded)
    .toMatchObject({value:true});
  const [done,ctx]=run(source,{flag:ESBoolean()});
  expect(done===Undefined).toBe(true);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

test("an opaque parent cannot be used to prove properties on an Error",()=>{
  const [done]=run(`
    const e=new Error("x");
    if(flag)Object.setPrototypeOf(e,parent);
    const proof=Object.getPrototypeOf(e)===Error.prototype;
  `,{parent:opaqueReference(ESObject()),flag:ESBoolean()});
  if(!isForkedCompletion(done))throw Error("Expected an opaque parent boundary");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("a conditional native Error cycle preserves the old link only on failure",()=>{
  const [done,ctx]=run(`
    const a=new Error("a"),b=new Error("b");
    if(flag)Object.setPrototypeOf(a,b);
    let caught=false;
    try{Object.setPrototypeOf(b,a);}catch(e){caught=e instanceof TypeError;}
    const proof=flag ? caught && Object.getPrototypeOf(b)===Error.prototype :
      !caught && Object.getPrototypeOf(b)===a;
  `,{flag:ESBoolean()});
  expect(done===Undefined).toBe(true);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

for(const action of ["Object.getPrototypeOf(e)","Reflect.getPrototypeOf(e)","Object.create(e)",
    "Object.setPrototypeOf(e,{})","Object.setPrototypeOf(Error(),e)"]){
  test("Node coded errors cannot establish an exact native prototype for "+action,()=>{
    const src='try{require("path").join(null);}catch(e){module.exports='+action+'===TypeError.prototype;}';
    withModuleFixture(src,filename=>{
      expect(nodeModuleObservation(filename)).toEqual({kind:"return",value:{type:"boolean",value:false}});
      const result=runFile({script:filename,args:[],runtime:"node@24.21.0",maxSteps:100000},dirname(filename));
      expect(result.status).toBe("analysis-stop");
      expect(result.completion).toMatchObject({kind:"unsupported"});
    });
  });
}

for(const argument of ["flag?'one':undefined","flag?'one':'two'","flag?1:2"]){
  test("construction preserves each Error identity before joining "+argument,()=>{
    const [done,ctx]=run(`
      const e=new TypeError(${argument});
      const before=Object.getPrototypeOf(e)===TypeError.prototype;
      const parent={detail:true};
      Object.setPrototypeOf(e,parent);
      const proof=before && e.detail && Reflect.getPrototypeOf(e)===parent;
    `,{flag:ESBoolean()});
    expect(done===Undefined).toBe(true);
    expect(ctx.value.scope.proof).toMatchObject({value:true});
  });
}
