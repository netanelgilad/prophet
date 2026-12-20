import { createCommonJSLoader, effectPaths, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { ExecutionContext } from "../src/execution-context/ExecutionContext";
import { getProperties, writeProperty } from "../src/execution-context/Heap";
import { opaqueReference } from "../src/execution-context/opaque-reference";
import { createJobQueue } from "../src/jobs";
import { createEventEmitterModel } from "../src/node/events";
import { createNetModel } from "../src/node/net";
import { ESObject, isESObject } from "../src/Object";
import { getRegExpPrototype } from "../src/regexp/RegExp";
import { ESString } from "../src/string/String";
import { resolveBoolean } from "../src/symbolic";
import { Any, ESNumber, TESBoolean } from "../src/types";
import { assertPinnedNode, nodeModuleObservation, withModuleFixture } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
const source = (body: string) => 'const net=require("net");\n'+body;
function load(body: string, inputs: Record<string,Any> = {}, initial = nodeInitialExecutionContext.value) {
  const nextTick=createJobQueue();
  const net=createNetModel(createEventEmitterModel(),{nextTick}).module;
  const global=ESObject({...initial.global.properties,...inputs});
  return createCommonJSLoader({"/app/index.cjs":source(body)},{builtins:{net}})
    .load("/app/index.cjs",ExecutionContext({...initial,global}));
}

test("classification matches pinned Node for decimal octets, compression, mixed tails and zone characters",()=>{
  const inputs=["","1","1.2.3","127.1","127.0.0.1","0.0.0.0","255.255.255.255","1.2.3.4.","01.2.3.4",
    " 1.2.3.4","1.2.3.4\n","０.0.0.0","1.2.3.4%z","127.0.0.1:80","::",":::","::1","[::1]",
    "1::1::2","1:::2","::1\n","::1%","::1%%z","::1%eth-0.2:1","::1%en_0","::fff:1.2.3.4%zone",
    "1.2.3.4::","1.2.3.4:1234","::ffff:01.2.3.4","FE80::Ad:0:00","abcd:1:2:3:4:5:6:7","::\0","::\ud800"];
  for(let n=0;n<=260;n++)inputs.push("1.2."+n+".4");
  for(let n=0;n<128;n++)inputs.push("fe80::1%"+String.fromCharCode(n));
  for(let n=0;n<=9;n++){
    const groups=new Array(n).fill("F00d");
    for(let i=0;i<=n;i++){
      const base=groups.slice(0,i).join(":")+"::"+groups.slice(i).join(":");
      inputs.push(base,base+(i===n?"":":")+"192.0.2.1",base+"%zone");
    }
    inputs.push(groups.join(":"),groups.concat(["192.0.2.1"]).join(":"));
  }
  for(let i=0;i<inputs.length;i+=32){
    const calls:string[]=[];
    for(const ip of inputs.slice(i,i+32))for(const f of ["isIP","isIPv4","isIPv6"]){
      calls.push("net."+f+"("+JSON.stringify(ip)+")");
    }
    const body="module.exports={"+calls.map((c,j)=>"k"+j+":"+c).join(",")+"};";
    const expected=withModuleFixture(source(body),f=>nodeModuleObservation(f));
    const [result,ctx]=load(body);
    if(!isESObject(result))throw Error("Missing address batch "+i);
    const values=getProperties(result,ctx);
    const entries=Object.keys(values).sort().map(k=>{
      const {type,value}=values[k] as {type:string,value:boolean|number};
      return [k,{type,value:type==="number"?String(value):value}];
    });
    expect(entries).toHaveLength(calls.length);
    expect({kind:"return",value:{type:"object",entries}}).toEqual(expected);
  }
});

for(const body of [
  'const f=net.isIP,v4=net.isIPv4,v6=net.isIPv6;module.exports=f===require("node:net").isIP&&f.name==="isIP"&&v4.name==="isIPv4"&&v6.name==="isIPv6"&&f.length===1&&v4.length===1&&v6.length===1&&f.call(null,"::1")===6&&v4.apply({},["1.2.3.4"])&&v6("::");',
  'module.exports=net.isIP()===0&&!net.isIPv4(null)&&!net.isIPv6(true)&&net.isIP(42)===0;',
  'let log="";const x={toString(){log+="s";return "127.0.0.1";}};function extra(){log+="a";}module.exports=net.isIP(x,extra())===4&&log==="as";',
  'let n=0;const x={toString(){n++;this.toString=function(){n++;return "::1";};return "x";}};module.exports=net.isIP(x)===6&&n===2;',
  'let n=0;const x={toString(){return ++n===1?"::1":"127.0.0.1";}};module.exports=net.isIP(x)===0&&n===2;',
  'let n=0;const x={toString(){return {};},valueOf(){n++;return "::1";}};module.exports=net.isIPv6(x)&&n===1;',
  'let n=0;const x={toString(){if(n++)throw 42;return "bad";}};try{net.isIP(x);}catch(e){module.exports=e===42&&n===2;}',
  'let n=0;try{net.isIPv4(Symbol());}catch(e){if(e instanceof TypeError)n++;}try{net.isIP({toString(){return Symbol.iterator;}});}catch(e){if(e instanceof TypeError)n++;}module.exports=n===2;',
  'const f=net.isIP;net.isIP=net.isIPv4=net.isIPv6=function(){return -1;};module.exports=net.isIP("::1")===-1&&f("::1")===6;'
])test("Node argument behavior "+body,()=>{
  withModuleFixture(source(body),f=>expect(nodeModuleObservation(f)).toEqual({kind:"return",value:{type:"boolean",value:true}}));
  const [done]=load(body);
  expect((done as any).value).toBe(true);
});

test("a finite text choice correlates all three classifications without a connection effect",()=>{
  const [done,ctx]=load('const s=flag?"127.0.0.1":"::1";const k=net.isIP(s),a=net.isIPv4(s),b=net.isIPv6(s);module.exports={proof:flag?k===4&&a&&!b:k===6&&b&&!a,incorrect:k===4};',{flag:ESBoolean()});
  if(!isESObject(done))throw Error("Expected classifications");
  const values=getProperties(done,ctx);
  expect(resolveBoolean(values.proof as TESBoolean,ctx.value.knowledge)).toBe(true);
  expect(resolveBoolean(values.incorrect as TESBoolean,ctx.value.knowledge)).toBeUndefined();
  for(const path of effectPaths(ctx.value.effects,ctx.value.knowledge)){
    expect(path.events.filter(e=>e.kind==="call").map(e=>e.call.operation)).toEqual(["net.isIP","net.isIPv4","net.isIPv6"]);
  }
});

for(const [expr,kind] of [
  ["net.isIP(open)","unsupported"],["net.isIPv6(unknown)","unsupported"],["net.isIPv4(opaque)","unsupported"],
  ["net.isIP(['127.0.0.1'])","unsupported"],["net.isIP(large)","budget"],["net.isIP(recursive)","budget"],
  ["new net.isIP('::')","unsupported"],["net.isIP.name='x'","unsupported"],["net.isIP.prototype","unsupported"],
  ["Object.keys(net.isIPv6)","unsupported"]
])test("a guarded classifier retains the other branch "+expr,()=>{
  const [done]=load('const recursive={toString(){return net.isIP(recursive);}};if(flag){'+expr+';}else module.exports=net.isIP("::1");',{
    flag:ESBoolean(),open:ESString(),unknown:{},opaque:opaqueReference(ESObject()),large:ESString("x".repeat(65537))
  });
  if(!isForkedCompletion(done))throw Error("Expected conditional address classification");
  expect((done.consequent[0] as any).kind).toBe(kind);
  expect((done.alternate[0] as any).value).toBe(6);
});

test("an altered RegExp execution protocol cannot produce a classifier proof",()=>{
  const altered=writeProperty(getRegExpPrototype(),"exec",ESNumber(1),nodeInitialExecutionContext);
  const [done]=load('module.exports=net.isIP("127.0.0.1");',{},altered.value);
  expect((done as any).kind).toBe("unsupported");
});

test("the second conversion runs only on the non-IPv4 path and preserves a throw",()=>{
  const [result,ctx]=load(`
    let n=0,output;
    const input={toString(){
      if (++n===1) return flag?"127.0.0.1":"::1";
      throw 7;
    }};
    try{output=net.isIP(input);}catch(e){output=e;}
    module.exports=flag?output===4&&n===1:output===7&&n===2;
  `,{flag:ESBoolean()});
  expect(resolveBoolean(result as TESBoolean,ctx.value.knowledge)).toBe(true);
  expect(effectPaths(ctx.value.effects,ctx.value.knowledge).map(path=>path.events.map(e=>e.kind).join(",")).sort())
    .toEqual(["call,return","call,throw"]);
});

test("a second conversion boundary retains the preceding hook effects and completed sibling",()=>{
  const [done]=load(`
    let n=0;
    const input={toString(){n++;return n===1?"bad":(flag?open:"::");}};
    module.exports=net.isIP(input)===6&&n===2;
  `,{flag:ESBoolean(),open:ESString()});
  if(!isForkedCompletion(done))throw Error("Expected conditional open input");
  expect((done.consequent[0] as any).kind).toBe("unsupported");
  expect((done.consequent[1].value.scope.n as any).value).toBe(2);
  expect((done.alternate[0] as any).value).toBe(true);
});

test("a supplied conditional exec absence cannot establish a concrete address",()=>{
  const p=getRegExpPrototype();
  const initial={...nodeInitialExecutionContext.value,heap:new Map([[p,{properties:p.properties,presence:{exec:ESBoolean()}}]])};
  const [done]=load('module.exports=net.isIPv4("127.0.0.1");',{},initial);
  expect((done as any).kind).toBe("unsupported");
});
