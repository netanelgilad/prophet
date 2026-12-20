import { execFileSync } from "child_process";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { Array as ESArray } from "../src/array/Array";
import { getObjectPrototype } from "../src/Object/prototype";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESString } from "../src/string/String";
import { resolveBoolean } from "../src/symbolic";
import { Any, ESNumber, TESBoolean } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

function run(source:string, extra:Record<string,Any>={}) {
  return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,{a:ESBoolean(),b:ESBoolean(),...extra}));
}

for(const source of [
  'const text=[a?"a":"b",a?"%20":"%3F",a?"%2F":"%3D",a?"%26":"%2B"].join("");const proof=a?text==="a%20%2F%26":text==="b%3F%3D%2B";',
  'const text=[a?null:5,,a?true:undefined].join(a?undefined:null);const proof=a?text===",,true":text==="5nullnull";',
  'const text=[a?NaN:-0,a?Infinity:false].join(a?"":"|");const proof=a?text==="NaNInfinity":text==="0|false";',
  'const x=[a?"a":"b"];x[1]=x;const text=[x,"end"].join(a?"/":"|");const proof=a?text==="a,/end":text==="b,|end";',
  'const text=[a,b,a].join(b?"-":"+");const proof=a?(b?text==="true-true-true":text==="true+false+true"):(b?text==="false-true-false":text==="false+false+false");',
  'const x=[];if(a){x[0]="a";x[1]="b";}else{x[0]="ab";x[1]="";}const proof=x.join("")==="ab";',
  'const text=[a?1:2].join(b?undefined:"");const proof=(a?text==="1":text==="2") && !(a?text==="2":text==="1");'
])test("primitive join preserves finite selections "+source,()=>{
  for(const a of [false,true])for(const b of [false,true]){
    expect(compareModule("const a="+a+",b="+b+";"+source+"module.exports=proof;").loaded).toMatchObject({value:true});
  }
  const [,ctx]=run(source);
  expect(resolveBoolean(ctx.value.scope.proof as TESBoolean,ctx.value.knowledge)).toBe(true);
});

test("independent guards, unknown numbers and open text do not yield a universal proof",()=>{
  const [,ctx]=run(`
    const x=[a?"a":"b",b?"a":"b"].join("");
    const wrong=a?x==="aa":x==="bb";
    const unknown=[number,"x"].join("")==="1x";
    const open=[text].join("")==="a";
  `,{number:ESNumber(),text:ESString()});
  for(const key of ["wrong","unknown","open"])expect(resolveBoolean(ctx.value.scope[key] as TESBoolean,ctx.value.knowledge)).toBeUndefined();
});

test("repeated guards scale with resolved alternatives",()=>{
  const [,ctx]=run(`
    const items=[];
    for(let i=0;i<512;i++)items[i]=a?"x":"y";
    const s=items.join("");
    const proof=a?s==="${"x".repeat(512)}":s==="${"y".repeat(512)}";
  `);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

for(const expression of [
  '[a?{}:"x"].join("")', '[a?Symbol():"x"].join("")',
  '["x",""].join(a?{}:"")', '[a?custom:"x"].join("")'
])test("unsupported conversions retain a completed alternative "+expression,()=>{
  const [done]=run(`
    let calls=0;const custom=[];custom.join=function(){calls++;return "y";};
    const proof=${expression}==="x" && calls===0;
  `);
  if(!isForkedCompletion(done))throw Error("Expected a retained unsupported side");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("oversized conditional separator stops before allocating, preserving the short alternative",()=>{
  const [done]=run('const proof=new Array(1026).join(a?large:"")==="";',{large:ESString("x".repeat(1024))});
  if(!isForkedCompletion(done))throw Error("Expected an output limit");
  expect(done.consequent[0]).toMatchObject({kind:"budget"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("nested join depth is bounded even on a concrete array chain",()=>{
  const [done]=run(`
    let x=["end"];
    for(let i=0;i<32;i++)x=[x];
    if(a)x.join();
    const proof=["x","y"].join() === "x,y";
  `);
  if(!isForkedCompletion(done))throw Error("Expected a depth budget");
  expect(done.consequent[0]).toMatchObject({kind:"budget"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("custom or uncertain nested conversions cannot be bypassed by a choice",()=>{
  const [,ctx]=run("const nested=['safe'];");
  const nested=Object.assign({},ctx.value.scope.nested,{unmodeledPropertyReads:["toString"]});
  const [done]=run('const proof=[a?nested:"x"].join("")==="x";',{nested});
  if(!isForkedCompletion(done))throw Error("Expected a guarded nested conversion");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

for(const [setup,target] of [
  ["const x=[];if(a)x[0]=Symbol();","x"],
  ["const x=new Array(1);if(a)x[0]=Symbol();","x"],
  ["const x=[];if(a)x[0]={toString(){n++;return 'x';}};","x"],
  ["const x=[];if(a)x[0]={toString(){n++;return 'x';}};","[x]"]
])test("uncertain element presence cannot hide conversion effects in "+target+" "+setup,()=>{
  const source=`
    let n=0,caught=false;
    ${setup}
    try{${target}.join("");}catch(e){caught=true;}
    const proof=n===0 && !caught;
  `;
  for(const a of [true,false]){
    const answer=execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
      ["--no-global-search-paths","-e","const a="+a+";"+source+"process.stdout.write(String(proof));"],
      {encoding:"utf8",env:{NODE_OPTIONS:"",NODE_PATH:""}});
    expect(answer).toBe(String(!a));
  }
  const [done]=run(source);
  if(!isForkedCompletion(done))throw Error("Expected unsupported conversion alongside the absent side");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

for(const source of [
  'const x=[];if(a)x[0]="x";else{x[0]="y";x[1]="z";}const s=x.join("-");const proof=a?s==="x":s==="y-z";',
  'const x=new Array(3);if(a)x[0]=1;else x[2]=2;const s=[x,"!"].join("");const proof=a?s==="1,,!":s===",,2!";',
  'const x=[1,2,3];x.length=a?0:2;x.length=4;x[3]=9;const s=x.join("-");const proof=a?s==="---9":s==="1-2--9";',
  'const x=[];if(a)x[1]="x";const s=x.join(a?"+":"-");const proof=a?s==="+x":s==="";'
])test("finite layout matches pinned Node "+source,()=>{
  for(const a of [true,false]){
    expect(compareModule("const a="+a+";"+source+"module.exports=proof;").loaded).toMatchObject({value:true});
  }
  const [,ctx]=run(source);
  expect(resolveBoolean(ctx.value.scope.proof as TESBoolean,ctx.value.knowledge)).toBe(true);
});

test("finite layout retains independent choices",()=>{
  const [,ctx]=run('const x=[];if(a)x[1]=b?"x":"y";const proof=x.join("")===(a?"x":"");');
  expect(resolveBoolean(ctx.value.scope.proof as TESBoolean,ctx.value.knowledge)).toBeUndefined();
});

test("finite layout checks inherited indices only on the path with a hole",()=>{
  const [done]=run('const x=[1];x.length=a?0:1;x.length=1;Object.prototype[0]=5;const proof=x.join("")==="1";');
  if(!isForkedCompletion(done))throw Error("Expected a guarded inherited lookup");
  expect(done.consequent[1].value.scope.proof).toMatchObject({value:true});
  expect(done.alternate[0]).toMatchObject({kind:"unsupported"});
});

test("finite layout bounds a long sparse alternative before allocation",()=>{
  const [done]=run('const x=[];if(a)x[0]=1;x.length=a?4294967295:0;const proof=x.join("")==="";');
  if(!isForkedCompletion(done))throw Error("Expected a size budget");
  expect(done.consequent[0]).toMatchObject({kind:"budget"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

for(const issue of ["unknown length","deep guard","missing slot","inherited unknown"])test("finite layout rejects "+issue,()=>{
  const x=ESArray([ESNumber(1)]);
  const [,ctx]=run("x.length=a?0:1;x.length=1;",{x});
  const entry=ctx.value.heap!.get(x)!;
  expect(entry.elements).toBeUndefined();
  const proto=getObjectPrototype(),previous=proto.unmodeledPropertyReads;
  try{
    if(issue==="unknown length")entry.properties.length=ESNumber();
    if(issue==="deep guard"){
      let guard=ESBoolean();
      for(let i=0;i<100;i++)guard={...ESBoolean(),expression:{kind:"not",operand:guard}};
      entry.properties.length={...ESNumber(),expression:{kind:"select",condition:guard,consequent:ESNumber(1),alternate:ESNumber(2)}};
    }
    if(issue==="missing slot"){entry.presence!["0"]=ESBoolean(true);delete entry.properties[0];}
    if(issue==="inherited unknown"){
      entry.presence!["0"]=ESBoolean(false);
      proto.unmodeledPropertyReads=["0"];
    }
    const [done,after]=evaluateCode("const proof=x.join('')==='';",ctx);
    expect(done).toMatchObject({kind:"unsupported"});
    expect(after.value.heap!.get(x)).toBe(entry);
  }finally{
    if(previous===undefined)delete proto.unmodeledPropertyReads;
    else proto.unmodeledPropertyReads=previous;
  }
});
