import { createCommonJSLoader, effectContext, effectPaths, evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { ExecutionContext, setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { dataAttributes, getProperties, getPropertyKeys } from "../src/execution-context/Heap";
import { createEventEmitterModel } from "../src/node/events";
import { ESObject } from "../src/Object";
import { ESString } from "../src/string/String";
import { Any, TESBoolean, WithProperties } from "../src/types";
import { assertPinnedNode, nodeModuleObservation, withModuleFixture } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
const setup=`
  const p=require("events").prototype;
  function app(){} function listener(){throw new Error("must not dispatch");}
  Object.getOwnPropertyNames(p).forEach(function(name){
    Object.defineProperty(app,name,Object.getOwnPropertyDescriptor(p,name));
  });
`;
function run(source:string, inputs:Record<string,Any>={}){
  const file="/app/use.cjs";
  const ctx=ExecutionContext({...nodeInitialExecutionContext.value,
    global:ESObject({...nodeInitialExecutionContext.value.global.properties,...inputs})});
  return createCommonJSLoader({[file]:setup+source},{builtins:{events:createEventEmitterModel().module}}).load(file,ctx);
}
function native(source:string){
  withModuleFixture(setup+source,file=>expect(nodeModuleObservation(file)).toEqual({
    kind:"return",value:{type:"boolean",value:true}
  }));
}

for(const call of ['app.on("mount",listener)','app.addListener("mount",listener)','p.on.call(app,"mount",listener)']){
  test("first registration on a mixed-in function "+call,()=>{
    const source=`
      const before=Object.getOwnPropertyDescriptor(app,"_events");
      const same=${call}===app,table=app._events;
      const slot=Object.getOwnPropertyDescriptor(table,"mount");
      const count=Object.getOwnPropertyDescriptor(app,"_eventsCount");
      module.exports=same && before.value===undefined && app._eventsCount===1 && app._maxListeners===undefined &&
        Object.getPrototypeOf(table)===null && Object.getOwnPropertyNames(table).join(",")==="mount" &&
        count.value===1 && count.writable && count.configurable && count.enumerable &&
        slot.value===listener && slot.configurable && slot.writable && slot.enumerable && app.on===p.on;
    `;
    native(source);
    const [result,ctx]=run(source);
    expect(result).toMatchObject({type:"boolean",value:true});
    const events=effectPaths(ctx.value.effects)[0].events;
    const [start,end]=events.filter(e=>e.call.operation==="events.on");
    expect([start.kind,end.kind]).toEqual(["call","return"]);
    expect(start.call===end.call).toBe(true);
    const receiver=start.call.receiver as WithProperties;
    const before=effectContext(start,ctx),after=effectContext(end,ctx);
    expect(getPropertyKeys(receiver,before)).toEqual(getPropertyKeys(receiver,after));
    expect(dataAttributes(receiver,before)===dataAttributes(receiver,after)).toBe(true);
    expect(getProperties(receiver,before)._events).toMatchObject({type:"undefined"});
    expect(getProperties(receiver,before)._eventsCount).toMatchObject({value:0});
    const table=getProperties(receiver,after)._events as WithProperties;
    expect(getProperties(table,after).mount===start.call.args[1]).toBe(true);
    expect(getProperties(receiver,after)._eventsCount).toMatchObject({value:1});
  });
}

test("conditional first writes on the same receiver stay independent",()=>{
  const body=`
    if(flag)app.on("first",listener);else app.on("second",listener);
    module.exports=app._eventsCount===1 && (flag?
      app._events.first===listener && !("second" in app._events):
      app._events.second===listener && !("first" in app._events));
  `;
  for(const flag of [true,false])native("const flag="+flag+";"+body);
  const [result,ctx]=run(body,{flag:ESBoolean()});
  expect(result).toMatchObject({type:"boolean",value:true});
  expect(effectPaths(ctx.value.effects)).toHaveLength(2);
});

test("an invalid listener throws before the table is initialized",()=>{
  const body='let caught=false;try{app.on("x",3)}catch(e){caught=e.code==="ERR_INVALID_ARG_TYPE"}module.exports=caught&&app._events===undefined&&app._eventsCount===0;';
  native(body);
  expect(run(body)[0]).toMatchObject({value:true});
});

for(const change of ['app._events={};','app._eventsCount=2;','app.on("x",listener);']){
  test("a changed storage branch cannot poison the pristine receiver "+change,()=>{
    const [result]=run('if(flag){'+change+'}app.on("mount",listener);module.exports=app._events.mount===listener;', {flag:ESBoolean()});
    if(!isForkedCompletion(result))throw Error("expected a partial registration");
    expect(result.consequent[0]).toMatchObject({kind:"unsupported"});
    expect(result.alternate[0]).toMatchObject({value:true});
  });
}

for(const op of ['app.on("mount",listener)','app.once("x",listener)','app.emit("mount")',
  'app.off("mount",listener)','app.listenerCount("mount")','app.on(open,listener)']){
  test("other operations stay guarded after registration "+op,()=>{
    const [result]=run('app.on("mount",listener);if(flag){'+op+';}else module.exports=app._events.mount===listener;',
      {flag:ESBoolean(),open:ESString()});
    if(!isForkedCompletion(result))throw Error("expected a guarded operation");
    expect(result.consequent[0]).toMatchObject({kind:"unsupported"});
    expect(result.alternate[0]).toMatchObject({value:true});
  });
}

for(const change of [
  "getter","missing","absent","nonwritable","order","unknown","presence","missing descriptor",
  "hidden","unrelated getter","bad order","bad presence","bad-wrapper","symbol-accessor",
  "flags-getter","bad-order-complete","nonbool-flag","nested getter","wrong select","wrapped order",
  "empty key","fake attributes","order iterator","attributes iterator","order includes","order prototype",
  "order unknown symbol","order index"
]){
  test("refuse malformed or incomplete supplied "+change,()=>{
    const [target,ctx]=run("module.exports=app;");
    const prior=ctx.value.heap!.get(target!)!;
    const properties={...prior.properties};
    const attributes=new Map(prior.attributes!);
    const presence:Record<string,TESBoolean>={...prior.presence};
    let keyOrder=prior.keyOrder,reads=0;
    if(change==="getter")Object.defineProperty(properties,"_events",{get(){reads++;throw Error("raw getter");}});
    if(change==="missing")delete properties._events;
    if(change==="missing descriptor")attributes.set("_events",undefined as any);
    if(change==="hidden")Object.defineProperty(properties,"_eventsCount",{enumerable:false});
    if(change==="unrelated getter")Object.defineProperty(properties,"tag",{enumerable:true,get(){reads++;throw Error("unexpected getter");}});
    if(change==="bad order")keyOrder={kind:"keys",keys:["_events","_eventsCount","ghost"]};
    if(change==="bad presence")presence._events=ESString("yes") as any;
    if(change==="absent")presence._events=ESBoolean(false);
    if(change==="nonwritable")attributes.set("_eventsCount",{...attributes.get("_eventsCount")!,writable:ESBoolean(false)});
    if(change==="order")keyOrder={kind:"keys",keys:["_events"]};
    if(change==="unknown")properties._eventsCount={};
    if(change==="presence")Object.defineProperty(presence,"_eventsCount",{get(){reads++;throw Error("raw presence");}});
    const heap=new Map(ctx.value.heap!);
    const live={...prior,properties,attributes,presence,keyOrder};
    if(change==="bad-wrapper")Object.defineProperty(live,"properties",{get(){reads++;throw Error("raw properties wrapper");}});
    if(change==="symbol-accessor")Object.defineProperty(properties,Symbol("x"),{enumerable:true,get(){reads++;throw Error("host symbol");}});
    if(change==="flags-getter")Object.defineProperty(attributes.get("_events")!,"writable",{get(){reads++;throw Error("host flag");}});
    if(change==="bad-order-complete")live.keyOrder={kind:"keys",keys:["_events","_eventsCount"]};
    if(change==="nonbool-flag")attributes.set("_events",{...attributes.get("_events")!,writable:{...ESBoolean(true),value:1} as any});
    if(change==="nested getter")properties._eventsCount={type:"number",expression:{
      kind:"select",condition:ESBoolean(true),consequent:{type:"number",value:0,get expression(){reads++;throw Error("bad branch");}},alternate:{type:"number",value:0}
    }};
    if(change==="wrong select")properties._eventsCount={type:"number",expression:{
      kind:"select",condition:{type:"number",value:1},consequent:{type:"number",value:0},alternate:{type:"number",value:0}
    }};
    if(change==="wrapped order")Object.defineProperty(live,"keyOrder",{get(){reads++;throw Error("key order");}});
    if(change==="empty key")live.keyOrder={kind:"keys",keys:["_events","_eventsCount",""]};
    if(change==="fake attributes")live.attributes=Object.create(Map.prototype);
    const trap=()=>{reads++;throw Error("unexpected storage access");};
    if(change==="attributes iterator")Object.defineProperty(attributes,Symbol.iterator,{get:trap});
    if(change.startsWith("order ")){
      const keys=Object.keys(properties);
      if(change==="order iterator")Object.defineProperty(keys,Symbol.iterator,{get:trap});
      if(change==="order includes")Object.defineProperty(keys,"includes",{get:trap});
      if(change==="order prototype")Object.setPrototypeOf(keys,Object.create(Array.prototype));
      if(change==="order unknown symbol")Object.defineProperty(keys,Symbol("tag"),{value:1});
      if(change==="order index")Object.defineProperty(keys,"0",{get:trap});
      live.keyOrder={kind:"keys",keys};
    }
    heap.set(target!,live);
    const initial=ExecutionContext({...ctx.value,heap});
    const [result]=evaluateCode('on.call(target,"x",function(){});',setVariablesInScope(initial,{target:target!,on:properties.on}));
    expect(reads).toBe(0);
    expect((result as any).kind).toBe("unsupported");
  });
}

test("aliased on with direct own writable fields and a special key",()=>{
  const body=`
    function other(){}
    other._events=undefined;
    other._eventsCount=0;
    const alias=p.addListener;
    const result=alias.call(other,"__proto__",listener);
    module.exports=result===other && other._events.__proto__===listener &&
      Object.getPrototypeOf(other._events)===null && other._eventsCount===1 &&
      app._events===undefined && app._eventsCount===0;
  `;
  native(body);
  expect(run(body)[0]).toMatchObject({value:true});
});

test("a later write to the public table cannot rewrite the earlier event snapshot",()=>{
  const [result,ctx]=run('app.on("evt",listener);app._events.evt=42;module.exports=app._events.evt;');
  expect(result).toMatchObject({value:42});
  const events=effectPaths(ctx.value.effects)[0].events;
  const returned=events.filter(event=>event.kind==="return" && event.call.operation==="events.on")[0];
  const after=effectContext(returned,ctx);
  const table=getProperties(returned.call.receiver as WithProperties,after)._events as WithProperties;
  expect(getProperties(table,after).evt===returned.call.args[1]).toBe(true);
  expect(getProperties(table,ctx).evt).toMatchObject({value:42});
});

test("a finite event-name choice retains its own name and registered value",()=>{
  const [result]=run(`
    app.on(flag?"a":"b",listener);
    module.exports=app._eventsCount===1 && (flag?app._events.a===listener:app._events.b===listener);
  `,{flag:ESBoolean()});
  expect(result).toMatchObject({value:true});
});

for(const event of ['"newListener"','"removeListener"','open','Symbol("custom")']){
  test("a guarded first name preserves the other initial registration "+event,()=>{
    const [result]=run('if(flag)app.on('+event+',listener);else module.exports=app.on("a",listener)===app;', {flag:ESBoolean(),open:ESString()});
    if(!isForkedCompletion(result))throw Error("expected conditional stop");
    expect(result.consequent[0]).toMatchObject({kind:"unsupported"});
    expect(result.alternate[0]).toMatchObject({value:true});
  });
}
