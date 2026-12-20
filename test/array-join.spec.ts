import { execFileSync } from "child_process";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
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
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
});
