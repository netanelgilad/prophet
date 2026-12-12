import { absentCiVariables, installCiInfo } from "./commonjs/ci-info";
import { spawnSync } from "child_process";
import { createHash } from "crypto";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "fs";
import { copySync, removeSync } from "fs-extra";
import { tmpdir } from "os";
import { join, resolve } from "path";
import { effectPaths, isExecutionBoundary, isForkedCompletion } from "../src";
import { getArrayElements, getProperties } from "../src/execution-context/Heap";
import { choiceOf, resolveBoolean, strictEquality } from "../src/symbolic";
import { ESString } from "../src/string/String";
import { ESNumber } from "../src/types";

const packageDirectory = resolve("node_modules/node-notifier");
const sourceHash = "6d8fdba983f2589ac744b68437918c63e679a962c4e06007b4f81cb089fdb103";
const manifestHash = "6e14169f6c3301bcb7746ed4816760dccbdf8362616f06b68c3e0f740dd9c5c9";
const cachePath = resolve(".yarn/cache/node-notifier-npm-5.4.0-11e1acc831-72e66e03fd.zip");
const cacheHash = "72e66e03fd0544c23302ba3d53c1a502809aee15b8c9406c79d5294e9bcfe04b43dc39c7b208c1f72912e6ddf93d6f9e0e830b135f424604b3d9e5822090d831";
const hash = (contents: Buffer, algorithm = "sha256") => createHash(algorithm).update(contents).digest("hex");
let directory: string;
beforeEach(() => { directory = realpathSync(mkdtempSync(join(tmpdir(), "prophet-notifier-startup-"))); });
afterEach(() => { removeSync(directory); });
// Inspection decoder preserves map/reference identity. It does not resume code.
function decodeGraph(graph: any): any {
  const objects = new Map<string, any>();
  for (const node of graph.nodes) objects.set(node.id, node.kind === "map" ? new Map() :
    node.kind === "array" ? new Array(node.length) : node.kind === "execution-context"
      ? { type: "ExecutionContext", value: Object.create(null) } : Object.create(null));
  const decode = (value: any): any => {
    if (!value || typeof value !== "object") return value;
    if (value.ref !== undefined) {
      if (!objects.has(value.ref)) throw new Error("Dangling graph reference");
      return objects.get(value.ref);
    }
    switch (value.primitive) {
      case "undefined": return undefined;
      case "NaN": return NaN;
      case "Infinity": return Infinity;
      case "-Infinity": return -Infinity;
      case "-0": return -0;
      default: throw new Error("Unknown graph primitive");
    }
  };
  for (const node of graph.nodes) for (const [key, value] of node.entries || []) {
    const target = objects.get(node.id);
    if (node.kind === "map") target.set(decode(key), decode(value));
    else (node.kind === "execution-context" ? target.value : target)[key] = decode(value);
  }
  const roots: any = {};
  for (const key of Object.keys(graph.roots)) roots[key] = decode(graph.roots[key]);
  return roots;
}
function cli(source: string, expectedStatus = 2, maxEvents = 0,
  options?: { callerDirectory: string; environment: object }) {
  const caller = options ? options.callerDirectory : directory;
  const target = join(caller, "node_modules/node-notifier");
  mkdirSync(join(caller, "node_modules"), { recursive:true });
  // Keep the complete existing package available; never rewrite/extract a helper.
  copySync(packageDirectory, target);
  expect(hash(readFileSync(join(target, "lib/checkGrowl.js")))).toBe(sourceHash);
  expect(hash(readFileSync(join(target, "package.json")))).toBe(manifestHash);
  writeFileSync(join(directory, "entry.cjs"), source);
  if (options) writeFileSync(join(directory, "input.json"), JSON.stringify(options.environment));
  const envArgs = options ? ["--environment", "input.json"] : [];
  const child = spawnSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    [resolve("bin/prophet.js"), ...envArgs, "--max-events", String(maxEvents), "--", "entry.cjs"], {
      cwd:directory,encoding:"utf8",timeout:30000,maxBuffer:32*1024*1024,
      env:{...process.env,NODE_OPTIONS:"",NODE_PATH:""}
    });
  expect(child.error).toBeUndefined(); expect(child.status).toBe(expectedStatus);
  if (expectedStatus === 0) expect(child.stderr).toBe("");
  const graph = JSON.parse(child.stdout);
  expect(Object.keys(graph).sort()).toEqual(["nodes","roots"]);
  return { roots:decodeGraph(graph), child, target };
}
function leaves(result: any[]): any[][] {
  return isForkedCompletion(result[0]) ? leaves(result[0].consequent).concat(leaves(result[0].alternate)) : [result];
}
// Select known alternatives in a merged final heap using this effect history.
// This is inspection only: unresolved values remain symbolic, identities survive.
function inspectPath(context:any,knowledge:any){
  const select=(value:any):any=>{
    const choice=choiceOf(value);if(!choice)return value;
    const known=resolveBoolean(choice.condition,knowledge);
    return known===undefined?value:select(known?choice.consequent:choice.alternate);
  };
  const heap=new Map();
  if(context.value.heap)context.value.heap.forEach((entry:any,key:any)=>{
    const properties:any={};for(const name of Object.keys(entry.properties))properties[name]=select(entry.properties[name]);
    heap.set(key,{...entry,properties,elements:entry.elements&&entry.elements.map(select)});
  });
  return {...context,value:{...context.value,heap,knowledge}};
}
function paths(roots: any) {
  const result: Array<{ completion: any; context: any; events: any[] }> = [];
  for (const [completion, context] of leaves([roots.completion, roots.current]))
    for (const path of effectPaths(context.value.effects, context.value.knowledge))
      result.push({ completion, context: inspectPath(context,path.knowledge), events: path.events as any[] });
  return result;
}
function calls(events: any[], operation: string): any[] {
  return events.filter(event => event.kind === "call" && event.call.operation === operation);
}
function messages(events: any[]): any[] { return calls(events, "console.log").map(event => event.call.args[0].value); }
function socketOf(events: any[]): any {
  const returned = events.filter(event => event.kind === "return" && event.call.operation === "net.connect");
  expect(returned).toHaveLength(1);
  return returned[0].value;
}
function phase(socket: any, context: any): any {
  expect(socket.hostSlots["node.net.socket"]).toBeDefined();
  return getProperties(socket.hostSlots["node.net.socket"], context) as any;
}

test("unchanged node-notifier helper returns before deferred submission and retains its 100ms timer", () => {
  expect(JSON.parse(readFileSync(join(packageDirectory,"package.json"),"utf8")).version).toBe("5.4.0");
  expect(hash(readFileSync(cachePath),"sha512")).toBe(cacheHash);
  expect(readFileSync(resolve("yarn.lock"),"utf8")).toContain("checksum: " + cacheHash);
  const { roots, child, target } = cli(`var check = require('node-notifier/lib/checkGrowl');
    var result = check({host:'127.0.0.1',port:23053}, function(error, available) { throw 'availability callback ran'; });
    if (result !== undefined) throw 'helper returned a value';
    console.log('helper returned');`, 2, 0);
  // A stopped default submission remains beside its admitted pending sibling.
  expect(child.stderr).not.toMatch(/connect requires|options require|callback requires/);
  const all = paths(roots); expect(all).toHaveLength(2);
  expect(all.filter(path => isExecutionBoundary(path.completion))).toHaveLength(1);
  const filename = join(target, 'lib/checkGrowl.js');
  expect(roots.program.sources.get(filename)).toEqual({sha256:sourceHash,byteLength:536});
  expect(roots.program.sources.get(join(target,'package.json'))).toEqual({sha256:manifestHash,byteLength:1954});
  const arms: any[] = [];
  for (const { events, context, completion } of all) {
    expect(messages(events)).toEqual(['helper returned']);
    const socket = socketOf(events);
    const connect = calls(events, 'net.connect')[0].call;
    expect(connect.args.map((value: any) => value.value)).toEqual([23053,'127.0.0.1']);
    expect(connect.origin.sourceFile).toBe(filename);
    expect(connect.origin.activation.sourceFile).toBe(filename);
    expect(connect.origin.activation.parent.sourceFile).toBe(join(directory,'entry.cjs'));
    const setter = calls(events, 'net.socket.setTimeout'); expect(setter).toHaveLength(1);
    expect(setter[0].call.receiver).toBe(socket);
    expect(setter[0].call.args).toMatchObject([{value:100}]);
    expect(setter[0].call.origin.activation).toBe(connect.origin.activation);
    const setterReturns = events.filter(event => event.kind === 'return' && event.call.operation === 'net.socket.setTimeout');
    expect(setterReturns).toHaveLength(1); expect(setterReturns[0].value).toBe(socket);
    const properties = getProperties(socket, context);
    expect(properties.timeout).toMatchObject({value:100});
    expect(properties.connecting).toMatchObject({value:true});
    expect(properties.destroyed).toMatchObject({value:false});
    const timer = getProperties(socket.hostSlots['node.net.timeout'], context);
    const arm = timer.arm; arms.push(arm);
    expect(getProperties(arm as any, context)).toMatchObject({
      active:{value:true},delay:{value:100},refed:{value:false}
    });
    const registrations = calls(events, 'events.on');
    expect(registrations.map(event => event.call.args[0].value)).toEqual(['connect','error']);
    for (const name of ['connect','error']) {
      const emitter = getProperties(socket.hostSlots['node.events'], context);
      const listeners = getArrayElements(emitter['event:'+name] as any, context)!;
      expect(listeners).toHaveLength(1);
      const listener = getProperties(listeners[0] as any, context);
      expect(listener.listener).toBe(registrations.filter(event => event.call.args[0].value === name)[0].call.args[1]);
      expect(listener.fired).toMatchObject({value:false});
      expect(listener.once).toMatchObject({value:false});
    }
    const submit = calls(events,'net.socket.submit'); expect(submit).toHaveLength(1);
    expect(submit[0].call.receiver).toBe(socket);
    expect(submit[0].call.origin.activation).toBeUndefined();
    const stopped = isExecutionBoundary(completion), state = phase(socket, context);
    expect(state.phase.value).toBe(stopped ? 'submission-failed' : 'submitted');
    expect(resolveBoolean(state.submissionAccepted,context.value.knowledge)).toBe(!stopped);
    expect(calls(events,'net.socket.end')).toHaveLength(0);
    const callOrder = events.filter(event => event.kind === 'call').map(event => event.call.operation);
    expect(callOrder.indexOf('net.socket.setTimeout')).toBeLessThan(callOrder.indexOf('console.log'));
    expect(callOrder.indexOf('console.log')).toBeLessThan(callOrder.indexOf('net.socket.initiate'));
  }
  expect(arms[0]).toBe(arms[1]);
  expect(roots.initial.value.effects).toBeUndefined();
});

test("unchanged helper's default localhost remains an explicit DNS boundary before timer or callback registration", () => {
  const { roots, target } = cli(`var check = require('node-notifier/lib/checkGrowl');
    console.log('before helper'); check(function(){throw 'callback';}); console.log('after helper');`);
  const all = paths(roots); expect(all).toHaveLength(1);
  const { completion, events } = all[0];
  expect(isExecutionBoundary(completion)).toBe(true);
  expect(messages(events)).toEqual(['before helper']);
  const invoked = calls(events,'net.connect'); expect(invoked).toHaveLength(1);
  expect(invoked[0].call.args.map((value: any) => value.value)).toEqual([23053,'localhost']);
  expect(invoked[0].call.origin.sourceFile).toBe(join(target,'lib/checkGrowl.js'));
  expect(events.filter(event => event.kind === 'return' && event.call.operation === 'net.connect')).toHaveLength(0);
  expect(calls(events,'net.socket.setTimeout')).toHaveLength(0);
  expect(calls(events,'net.socket.submit')).toHaveLength(0);
});

test("two unchanged helper invocations retain separate timers before independent FIFO submission outcomes", () => {
  const { roots } = cli(`var check = require('node-notifier/lib/checkGrowl');
    check({host:'127.0.0.1',port:23053}, function(){throw 'first callback';});
    check({host:'127.0.0.1',port:23054}, function(){throw 'second callback';});
    console.log('both returned');`);
  const all = paths(roots); expect(all).toHaveLength(3);
  expect(all.filter(path => !isExecutionBoundary(path.completion))).toHaveLength(1);
  for (const { events, context } of all) {
    expect(messages(events)).toEqual(['both returned']);
    const sockets = events.filter(event => event.kind === 'return' && event.call.operation === 'net.connect').map(event => event.value);
    expect(sockets).toHaveLength(2); expect(sockets[0]).not.toBe(sockets[1]);
    const arms = sockets.map(socket => getProperties(socket.hostSlots['node.net.timeout'],context).arm);
    expect(arms[0]).not.toBe(arms[1]);
    for (const arm of arms) expect(getProperties(arm as any,context)).toMatchObject({
      active:{value:true},delay:{value:100},refed:{value:false}
    });
    const submits = calls(events,'net.socket.submit');
    expect(submits.length).toBeGreaterThanOrEqual(1); expect(submits.length).toBeLessThanOrEqual(2);
    expect(submits[0].call.receiver).toBe(sockets[0]);
    if (submits.length === 2) {
      expect(submits[1].call.receiver).toBe(sockets[1]);
      expect(phase(sockets[0],context).submissionAccepted).not.toBe(phase(sockets[1],context).submissionAccepted);
    } else expect(phase(sockets[1],context).phase.value).toBe('queued');
  }
});

test("finite caller configuration keeps the real helper's supported and unsupported host histories separate", () => {
  const { roots } = cli(`var check = require('node-notifier/lib/checkGrowl');
    var host = Math.random() < 0.5 ? '127.0.0.1' : 'ordinary.example';
    check({host:host,port:23053}, function(){throw 'callback';}); console.log('returned');`);
  const all = paths(roots); expect(all).toHaveLength(3);
  expect(all.filter(path => messages(path.events).length === 1)).toHaveLength(2);
  for (const { events, completion } of all) {
    const invocation = calls(events,'net.connect')[0].call;
    if (messages(events).length === 1) {
      expect(messages(events)).toEqual(['returned']);
      expect(invocation.args).toHaveLength(2);
      expect(calls(events,'net.socket.setTimeout')).toHaveLength(1);
      expect(calls(events,'net.socket.submit')).toHaveLength(1);
    } else {
      expect(isExecutionBoundary(completion)).toBe(true);
      expect(calls(events,'net.socket.setTimeout')).toHaveLength(0);
      expect(calls(events,'net.socket.submit')).toHaveLength(0);
    }
  }
});

test("pinned native socket timers retain public timeout writes, unrefed arms and cancellation without transport", () => {
  // This oracle invokes only controlled built-in API fixtures, never the package.
  // Private timer inspection describes native state; it is not a guest timer API.
  const source = `
    const net=require('net'),dns=require('dns');
    const TCP=process.binding('tcp_wrap').TCP;
    const prohibited=[],deliveries=[],rows=[];
    function forbidden(name){prohibited.push(name);throw new Error('prohibited '+name);}
    TCP.prototype.connect=function(){forbidden('TCP');};
    TCP.prototype.connect6=function(){forbidden('TCP6');};
    process.binding('pipe_wrap').Pipe.prototype.connect=function(){forbidden('IPC');};
    dns.lookup=function(){forbidden('DNS');};
    const repr=value=>Object.is(value,-0)?'-0':String(value);
    function run(label,delays){
      const socket=net.connect(23053,'127.0.0.1',()=>deliveries.push('connect'));
      socket.on('timeout',()=>deliveries.push('timeout'));
      socket.on('connectionAttempt',()=>deliveries.push('attempt'));
      const key=Object.getOwnPropertySymbols(socket).find(key=>String(key)==='Symbol(timeout)');
      if(!key)throw new Error('Missing native timer symbol');
      const row={label,initialTimeout:repr(socket.timeout),steps:[]};rows.push(row);
      for(const delay of delays){
        const before=socket[key];let same=false,error;
        try{same=socket.setTimeout(delay)===socket;}
        catch(e){error={name:e.name,code:e.code,message:e.message};}
        const timer=socket[key];
        row.steps.push({input:repr(delay),publicTimeout:repr(socket.timeout),same,error,
          preservedTimer:timer===before,
          timer:timer?{delay:timer._idleTimeout,active:!timer._destroyed,refed:timer.hasRef()}:null});
      }
      socket.destroy();
      const timer=socket[key];row.afterDestroy={publicTimeout:repr(socket.timeout),connecting:socket.connecting,
        destroyed:socket.destroyed,timerActive:timer?!timer._destroyed:false};
    }
    run('positive',[100]);run('reset',[100,200]);run('zero',[100,0]);run('negative-zero',[100,-0]);
    run('rearm',[100,0,50]);run('negative',[100,-1]);run('negative-fraction',[100,-0.5]);
    run('nan',[100,NaN]);run('infinity',[100,Infinity]);run('negative-infinity',[100,-Infinity]);
    run('maximum',[2147483647]);
    setImmediate(()=>process.stdout.write(JSON.stringify({version:process.version,rows,prohibited,deliveries})));`;
  const child=spawnSync(process.env.PROPHET_NODE_BINARY || process.execPath,['-e',source],{
    encoding:'utf8',timeout:10000,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''}
  });
  expect(child.error).toBeUndefined();expect(child.status).toBe(0);expect(child.stderr).toBe('');
  const result=JSON.parse(child.stdout);
  expect(result.version).toBe('v24.21.0');expect(result.prohibited).toEqual([]);expect(result.deliveries).toEqual([]);
  const row=(label:string)=>result.rows.filter((item:any)=>item.label===label)[0];
  for(const item of result.rows){
    expect(item.initialTimeout).toBe('undefined');
    expect(item.afterDestroy).toMatchObject({connecting:false,destroyed:true,timerActive:false});
  }
  expect(row('positive').steps[0]).toMatchObject({same:true,publicTimeout:'100',timer:{delay:100,active:true,refed:false}});
  expect(row('reset').steps[1]).toMatchObject({same:true,publicTimeout:'200',timer:{delay:200,active:true,refed:false}});
  for(const label of ['zero','negative-zero']){
    expect(row(label).steps[1]).toMatchObject({same:true,publicTimeout:label==='zero'?'0':'-0',timer:{active:false}});
    expect(row(label).afterDestroy.publicTimeout).toBe(label==='zero'?'0':'-0');
  }
  expect(row('rearm').steps[2]).toMatchObject({same:true,publicTimeout:'50',timer:{delay:50,active:true,refed:false}});
  expect(row('maximum').steps[0]).toMatchObject({same:true,publicTimeout:'2147483647',timer:{delay:2147483647,active:true,refed:false}});
  for(const [label,value] of [['negative','-1'],['negative-fraction','-0.5'],['nan','NaN'],['infinity','Infinity'],['negative-infinity','-Infinity']]){
    const step=row(label).steps[1];
    expect(step).toMatchObject({same:false,publicTimeout:value,preservedTimer:true,timer:{delay:100,active:true,refed:false},
      error:{name:'RangeError',code:'ERR_OUT_OF_RANGE',message:'The value of "msecs" is out of range. It must be a non-negative finite number. Received '+value}});
    expect(row(label).afterDestroy.publicTimeout).toBe(value);
  }
});

test("one TCP completion runs unchanged checkGrowl end and its real availability callback before normal read registration",()=>{
  const {roots,target}=cli(`var check=require('node-notifier/lib/checkGrowl');
    check({host:'127.0.0.1',port:23053},function(error,available){
      if(error!==null||available!==true)throw 'callback arguments';console.log('availability callback');
    });console.log('helper returned');`,2,1);
  const all=paths(roots);expect(all).toHaveLength(6);
  const waiting=all.filter(path=>!calls(path.events,'net.socket.completion').length&&!isExecutionBoundary(path.completion));expect(waiting).toHaveLength(1);
  const socket=socketOf(waiting[0].events);
  const previousArm=getProperties(socket.hostSlots['node.net.timeout'],waiting[0].context).arm;
  const full=all.filter(path=>calls(path.events,'net.socket.end').length===1);
  expect(full).toHaveLength(1);
  const {events,context,completion}=full[0];
  expect(isExecutionBoundary(completion)).toBe(false);
  expect(socketOf(events)).toBe(socket);
  expect(messages(events)).toEqual(['helper returned','availability callback']);
  expect(getProperties(socket,context)).toMatchObject({connecting:{value:false},
    writable:{value:false},writableEnded:{value:true},writableFinished:{value:false}});
  expect(phase(socket,context)).toMatchObject({phase:{value:'connected'},completionPending:{value:false}});
  const outcome=getProperties(phase(socket,context).completion,context) as any;
  for(const value of [outcome.success,outcome.readable,outcome.writable])expect(resolveBoolean(value,context.value.knowledge)).toBe(true);
  const filename=join(target,'lib/checkGrowl.js');
  expect(roots.program.sources.get(filename)).toEqual({sha256:sourceHash,byteLength:536});
  expect(roots.program.sources.get(join(target,'package.json'))).toEqual({sha256:manifestHash,byteLength:1954});
  const end=calls(events,'net.socket.end')[0].call;
  expect(end.receiver).toBe(socket);expect(end.args).toEqual([]);
  expect(end.origin.sourceFile).toBe(filename);expect(end.origin.activation.sourceFile).toBe(filename);
  expect(end.origin.activation.parent).toBeUndefined();
  const entries=getArrayElements(getProperties(socket.hostSlots['node.events'],context)['event:connect'] as any,context)!;
  expect(entries).toHaveLength(1);
  expect(end.origin.activation.target).toBe(getProperties(entries[0] as any,context).listener);
  const shutdown=calls(events,'net.socket.shutdown');expect(shutdown).toHaveLength(1);
  expect(shutdown[0].call.receiver).toBe(socket);expect(shutdown[0].call.origin.activation).toBe(end.origin.activation);
  const endReturn=events.filter(event=>event.kind==='return'&&event.call===end);
  expect(endReturn).toHaveLength(1);expect(endReturn[0].value).toBe(socket);
  const availability=calls(events,'console.log')[1];
  expect(availability.call.origin.sourceFile).toBe(join(directory,'entry.cjs'));
  expect(availability.call.origin.activation.parent).toBe(end.origin.activation);
  expect(events.indexOf(endReturn[0])).toBeLessThan(events.indexOf(availability));
  const completionCall=calls(events,'net.socket.completion')[0].call;
  expect(completionCall.receiver).toBe(socket);expect(completionCall.origin.activation).toBeUndefined();
  const active=getProperties(context.value.global.hostSlots.externalEvents,context).active;
  expect(active).toMatchObject({type:'undefined'});
  const refreshed=getProperties(socket.hostSlots['node.net.timeout'],context).arm;
  const beforeEnd={value:{...context.value,heap:calls(events,'net.socket.end')[0].heap}};
  expect(getProperties(socket.hostSlots['node.net.timeout'],beforeEnd).arm).toBe(refreshed);
  expect(refreshed).not.toBe(previousArm);
  expect(getProperties(previousArm as any,context).active).toMatchObject({value:false});
  expect(getProperties(refreshed as any,context)).toMatchObject({active:{value:true},delay:{value:100},refed:{value:false}});
  expect(getProperties(socket.hostSlots['node.net.shutdown'],context)).toMatchObject({pending:{value:true}});
  expect(getProperties(socket.hostSlots['node.stream.writable'],context)).toMatchObject({
    ending:{value:true},ended:{value:true},finalCalled:{value:true},finalPending:{value:true},
    prefinished:{value:false},finished:{value:false}});
  expect(context.value.activation).toBeUndefined(); // Both interpreted callbacks returned before native read registration.
  expect(calls(events,'net.socket.readStart')).toHaveLength(1);
  expect(getProperties(socket.hostSlots['node.net.read'],context)).toMatchObject({handleReading:{value:true},pending:{value:true}});
  expect(getProperties(socket.hostSlots['node.stream.readable'],context) as any).toMatchObject({reading:{value:true},sync:{value:false},ended:{value:false}});
  expect(getProperties(socket.hostSlots['node.stream.readable'],context).length).toMatchObject({value:0});
  expect(calls(events,'net.socket.readStart')[0].call.origin.activation).toBeUndefined();
  expect(events.filter(event=>event.kind==='return'&&event.call.operation==='net.socket.complete')).toHaveLength(1);
  for(const path of all.filter(path=>path!==full[0])){
    expect(messages(path.events)).toEqual(['helper returned']);
    expect(calls(path.events,'net.socket.shutdown')).toHaveLength(0);
    expect(getProperties(socketOf(path.events).hostSlots['node.net.shutdown'],path.context)).toMatchObject({pending:{value:false}});
  }
});

for(const cutoff of ['throw','boundary'])test(`unchanged helper caller ${cutoff} occurs after end and preserves its actual activation semantics`,()=>{
  const {roots,target}=cli(`var check=require('node-notifier/lib/checkGrowl');
    check({host:'127.0.0.1',port:23053},function(error,available){
      if(error!==null||available!==true)throw 'wrong args';console.log('caller entered');
      ${cutoff==='throw'?"throw 'caller failure';":"require('net').createServer();"}
      console.log('caller continued');
    });`,2,1);
  const selected=paths(roots).filter(path=>messages(path.events).includes('caller entered'));
  expect(selected).toHaveLength(1);
  const {events,context,completion}=selected[0],socket=socketOf(events);
  expect(messages(events)).toEqual(['caller entered']);
  const end=calls(events,'net.socket.end')[0].call,logged=calls(events,'console.log')[0].call;
  expect(logged.origin.activation.parent).toBe(end.origin.activation);
  expect(end.origin.sourceFile).toBe(join(target,'lib/checkGrowl.js'));
  expect(getProperties(socket.hostSlots['node.net.shutdown'],context)).toMatchObject({pending:{value:true}});
  expect(events.filter(event=>event.kind==='return'&&event.call===end)).toHaveLength(1);
  const active=getProperties(context.value.global.hostSlots.externalEvents,context).active;
  if(cutoff==='throw'){
    expect(completion).toMatchObject({type:'ThrownValue',value:{value:'caller failure'}});
    expect(active).toMatchObject({type:'undefined'});expect(context.value.activation).toBeUndefined();
  }else{
    expect(isExecutionBoundary(completion)).toBe(true);expect(completion.message).toMatch(/createServer/);
    expect(context.value.activation).toBe(logged.origin.activation);
    expect(context.value.activation.parent).toBe(end.origin.activation);
    expect(getProperties(active as any,context).receiver).toBe(socket);
  }
  expect(calls(events,'net.socket.readStart')).toHaveLength(0);
});

test("second selected arrival completes unchanged checkGrowl shutdown while reads and timer remain pending",()=>{
 const {roots,target}=cli(`var check=require('node-notifier/lib/checkGrowl');
 check({host:'127.0.0.1',port:23053},function(error,available){
 if(error!==null||available!==true)throw 'callback arguments';console.log('availability callback');
 });console.log('helper returned');`,2,2);
 const all=paths(roots),completed=all.filter(path=>(getProperties(socketOf(path.events),path.context).writableFinished as any).value===true);
 expect(completed).toHaveLength(1);
 const waiting=all.filter(path=>calls(path.events,'net.socket.end').length===1&&(getProperties(socketOf(path.events),path.context).writableFinished as any).value===false);
 expect(waiting).toHaveLength(1);
 const path=completed[0],socket=socketOf(path.events),filename=join(target,'lib/checkGrowl.js');
 expect(isExecutionBoundary(path.completion)).toBe(false);
 expect(messages(path.events)).toEqual(['helper returned','availability callback']);
 expect(roots.program.sources.get(filename)).toEqual({sha256:sourceHash,byteLength:536});
 expect(roots.program.sources.get(join(target,'package.json'))).toEqual({sha256:manifestHash,byteLength:1954});
 expect(getProperties(socket.hostSlots['node.net.shutdown'],path.context)).toMatchObject({pending:{value:false}});
 expect(getProperties(socket.hostSlots['node.stream.writable'],path.context)).toMatchObject({finalPending:{value:false},prefinished:{value:true},finished:{value:true}});
 expect(getProperties(socket.hostSlots['node.net.read'],path.context)).toMatchObject({handleReading:{value:true},pending:{value:true}});
 expect(getProperties(socket.hostSlots['node.stream.readable'],path.context)).toMatchObject({reading:{value:true},ended:{value:false},endEmitted:{value:false}});
 const end=calls(path.events,'net.socket.end')[0],beforeEnd={value:{...path.context.value,heap:end.heap}};
 const timer=getProperties(socket.hostSlots['node.net.timeout'],path.context).arm;
 expect(getProperties(socket.hostSlots['node.net.timeout'],beforeEnd).arm).toBe(timer);
 expect(getProperties(timer as any,path.context)).toMatchObject({active:{value:true},delay:{value:100}});
 expect(end.call.origin.sourceFile).toBe(filename);
 expect(calls(path.events,'console.log')[1].call.origin.activation.parent).toBe(end.call.origin.activation);
 expect(path.context.value.activation).toBeUndefined();
 expect(getProperties(path.context.value.global.hostSlots.externalEvents,path.context).active).toMatchObject({type:'undefined'});
});

for (const maxEvents of [0, 1]) test(`a declared flag controls a nested dependency's deferred TCP submission with horizon ${maxEvents}`, () => {
  const callerDirectory = join(directory, "node_modules/status-indicator");
  mkdirSync(callerDirectory, { recursive:true });
  const callerFile = join(callerDirectory, "index.js");
  const callerManifest = join(callerDirectory, "package.json");
  writeFileSync(join(directory, "package.json"), JSON.stringify({
    name:"desktop-fixture", version:"1.0.0", dependencies:{ "status-indicator":"1.0.0" }
  }));
  writeFileSync(callerManifest, JSON.stringify({
    name:"status-indicator", version:"1.0.0", main:"index.js", dependencies:{ "node-notifier":"5.4.0" }
  }));
  writeFileSync(callerFile, `
    const check = require("node-notifier/lib/checkGrowl");
    if (typeof check !== "function") throw "missing helper";
    console.log("loaded");
    module.exports = function updateStatus() {
      if (process.env.CHECK_STATUS === "yes") {
        check({host:process.env.STATUS_HOST, port:23053}, function(error, available) {
          console.log(available ? "available" : "unavailable");
        });
      }
    };
  `);
  const { roots, target } = cli(`
    const manifest = require("./package.json");
    const update = require("status-indicator");
    update();
    console.log("returned");
    module.exports = manifest.version;
  `, 2, maxEvents, { callerDirectory, environment: {
    version:1, values:{ enabled:{symbolic:"boolean"}, direct:{symbolic:"boolean"} },
    process:{ env:{
      CHECK_STATUS:{select:{condition:{ref:"enabled"}, then:"yes", else:"no"}},
      STATUS_HOST: maxEvents === 0 ? "127.0.0.1" :
        {select:{condition:{ref:"direct"}, then:"127.0.0.1", else:"localhost"}}
    } }
  }});
  const entry = join(directory, "entry.cjs");
  const filename = join(target, "lib/checkGrowl.js");
  const sources = roots.program.sources;
  for (const path of [entry, join(directory,"package.json"), callerManifest, callerFile]) {
    const bytes = readFileSync(path);
    expect(sources.get(path)).toEqual({sha256:hash(bytes), byteLength:bytes.length});
  }
  expect(sources.get(filename)).toEqual({sha256:sourceHash,byteLength:536});
  expect(sources.get(join(target, "package.json"))).toEqual({sha256:manifestHash,byteLength:1954});
  const values = roots.initial.value.global.hostSlots["node.environment"].values;
  const enabled = values.get("enabled");
  expect(enabled).toMatchObject({type:"boolean",value:undefined});
  const all = paths(roots);
  expect(all).toHaveLength(maxEvents === 0 ? 3 : 8);
  const histories: string[] = [];
  for (const {events, context, completion} of all) {
    const active = resolveBoolean(enabled, context.value.knowledge);
    expect(active).toBeDefined();
    const direct = resolveBoolean(values.get("direct"), context.value.knowledge);
    const loaded = calls(events, "console.log")[0].call;
    expect(loaded.args[0].value).toBe("loaded");
    expect(loaded.origin.sourceFile).toBe(callerFile);
    if (!isExecutionBoundary(completion)) expect(completion).toMatchObject({type:"string",value:"1.0.0"});
    const operations = events.filter(e=>e.kind==="call").map(e=>e.call.operation);
    if (!active) {
      expect(direct).toBeUndefined();
      expect(messages(events)).toEqual(["loaded","returned"]);
      expect(operations.filter(op=>op.startsWith("net."))).toEqual([]);
      expect(isExecutionBoundary(completion)).toBe(false);
      histories.push("disabled");
      continue;
    }
    expect(calls(events,"net.connect")).toHaveLength(1);
    const connect = calls(events, "net.connect")[0].call;
    expect(connect.origin.sourceFile).toBe(filename);
    expect(connect.origin.activation.sourceFile).toBe(filename);
    expect(connect.origin.activation.parent.sourceFile).toBe(callerFile);
    expect(connect.origin.activation.parent.parent.sourceFile).toBe(entry);
    const knowledge = context.value.knowledge;
    if (maxEvents === 1) expect(direct).toBeDefined();
    const address = direct === false ? "localhost" : "127.0.0.1";
    expect(resolveBoolean(strictEquality(connect.args[1], ESString(address), knowledge), knowledge)).toBe(true);
    expect(connect.args[0].value).toBe(23053);
    if (direct === false) {
      expect(completion).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
      expect(completion.message).toMatch(/canonical IPv4/);
      expect(messages(events)).toEqual(["loaded"]);
      expect(operations.filter(op=>op.startsWith("net."))).toEqual(["net.connect"]);
      expect(events.some(e=>e.kind==="return" && e.call===connect)).toBe(false);
      histories.push("dns");
      continue;
    }
    expect(operations.filter(op=>op.startsWith("net.") || op==="console.log").slice(0,6)).toEqual([
      "console.log", "net.connect", "net.socket.setTimeout", "console.log", "net.socket.initiate", "net.socket.submit"
    ]);
    const socket = socketOf(events);
    expect(calls(events,"net.socket.submit")).toHaveLength(1);
    const submit = calls(events,"net.socket.submit")[0].call;
    expect(submit.receiver).toBe(socket);
    expect(submit.args).toHaveLength(3);
    for (const [index, expected] of [ESString("127.0.0.1"), ESNumber(23053), ESNumber(4)].entries()) {
      expect(resolveBoolean(strictEquality(submit.args[index],expected,knowledge),knowledge)).toBe(true);
    }
    expect(submit.origin.activation).toBeUndefined();
    // The helper has already returned. Its actual enqueue site still explains
    // why this deferred host operation runs, without reviving its stack.
    const cause = submit.origin.scheduledBy;
    expect(cause).toBeDefined();
    expect(cause).toBe(calls(events,"net.socket.initiate")[0].call.origin.scheduledBy);
    expect(cause.sourceFile).toBe(filename);
    expect(cause.activation).toBe(connect.origin.activation);
    expect(cause.parent).toBeUndefined();
    expect(connect.origin.scheduledBy).toBeUndefined();
    const state = phase(socket,context);
    const stopped = isExecutionBoundary(completion);
    const accepted = state.phase.value !== "submission-failed";
    expect(resolveBoolean(state.submissionAccepted, knowledge)).toBe(accepted);
    const completed = calls(events,"net.socket.completion");
    if (!completed.length) {
      expect(stopped).toBe(!accepted);
      expect(messages(events)).toEqual(["loaded","returned"]);
      if (stopped) expect(completion.message).toMatch(/immediate submission failure/);
      else expect(state.completionPending).toMatchObject({value:true});
      histories.push(state.phase.value);
      continue;
    }
    expect(maxEvents).toBe(1);
    expect(completed).toHaveLength(1);
    expect(completed[0].call.receiver).toBe(socket);
    expect(completed[0].call.origin.scheduledBy).toBeUndefined();
    expect(state.completionPending).toMatchObject({value:false});
    expect(operations.indexOf("net.socket.completion")).toBeGreaterThan(operations.indexOf("net.socket.submit"));
    if (stopped) {
      expect(messages(events)).toEqual(["loaded","returned"]);
      expect(calls(events,"net.socket.end")).toHaveLength(0);
      const reason = completion.message.match(/connection completion failure|partial readable|partial writable/);
      expect(reason).toBeTruthy();
      histories.push(reason[0]);
    } else {
      expect(state.phase.value).toBe("connected");
      expect(messages(events)).toEqual(["loaded","returned","available"]);
      const end = calls(events,"net.socket.end")[0].call;
      expect(end.receiver).toBe(socket);
      expect(end.origin.sourceFile).toBe(filename);
      expect(end.origin.activation.parent).toBeUndefined();
      const report = calls(events,"console.log")[2].call;
      expect(report.origin.sourceFile).toBe(callerFile);
      expect(report.origin.activation.parent).toBe(end.origin.activation);
      histories.push("connected");
    }
  }
  const expected = ["disabled","submission-failed","submitted"];
  if (maxEvents === 1) expected.push("dns","connection completion failure","partial readable","partial writable","connected");
  expect(histories.sort()).toEqual(expected.sort());
}, 40000);

// Only the nested adapter changes version. Both trees use the same application,
// parent module, published package sources, input domain and zero-event horizon.
test("a transitive update introduces a conditional local status check identified by package and origin", () => {
  const parent = join(directory,"node_modules/status-indicator");
  const callerDirectory = join(parent,"node_modules/status-adapter");
  mkdirSync(callerDirectory,{recursive:true});
  installCiInfo(callerDirectory);
  writeFileSync(join(directory,"package.json"),JSON.stringify({
    name:"desktop-fixture",version:"1.0.0",dependencies:{"status-indicator":"1.0.0"}
  }));
  writeFileSync(join(parent,"package.json"),JSON.stringify({
    name:"status-indicator",version:"1.0.0",main:"index.js",dependencies:{"status-adapter":"^1.0.0"}
  }));
  writeFileSync(join(parent,"index.js"),'module.exports = require("status-adapter");');
  const adapter = join(callerDirectory,"index.js");
  const entry = 'const update = require("status-indicator"); update(); console.log("returned");';
  const environment = {version:1,values:{enabled:{symbolic:"boolean"},local:{symbolic:"boolean"}},process:{env:{
    ...absentCiVariables(),TRAVIS:{select:{condition:{ref:"enabled"},then:"true",else:""}},
    TRAVIS_PULL_REQUEST:"12",STATUS_HOST:{select:{condition:{ref:"local"},then:"127.0.0.1",else:"localhost"}}
  }}};
  const versions = ["1.0.0","1.1.0"];
  const origins: string[] = [];
  for (const version of versions) {
    const updated = version === "1.1.0";
    const manifest = join(callerDirectory,"package.json");
    writeFileSync(manifest,JSON.stringify({name:"status-adapter",version,main:"index.js",
      dependencies:{"node-notifier":"5.4.0","is-ci":"2.0.0"}}));
    writeFileSync(adapter,`
      const ci = require("is-ci");
      const check = require("node-notifier/lib/checkGrowl");
      module.exports = function update() {
        if (ci) {
          console.log("detected");
          ${updated ? 'check({host:process.env.STATUS_HOST,port:23053},function(){});' : ""}
        }
      };
    `);
    const {roots,target} = cli(entry,updated?2:0,0,{callerDirectory,environment});
    const values = roots.initial.value.global.hostSlots["node.environment"].values;
    const enabled = values.get("enabled");
    const helper = join(target,"lib/checkGrowl.js");
    for (const path of [adapter,manifest,helper,join(parent,"index.js"),
      join(callerDirectory,"node_modules/is-ci/index.js"),join(callerDirectory,"node_modules/ci-info/index.js"),
      join(callerDirectory,"node_modules/ci-info/vendors.json")]) {
      expect(roots.program.sources.get(path).sha256).toBe(hash(readFileSync(path)));
    }
    origins.push(roots.program.sources.get(adapter).sha256);
    const outcomes: string[] = [];
    for (const {events,context,completion} of paths(roots)) {
      const active = resolveBoolean(enabled,context.value.knowledge);
      expect(active).toBeDefined();
      const local = resolveBoolean(values.get("local"),context.value.knowledge);
      if (updated && active) expect(local).toBeDefined();
      else expect(local).toBeUndefined();
      expect(messages(events)).toEqual(!active ? ["returned"] :
        local === false ? ["detected"] : ["detected","returned"]);
      const reads = calls(events,"process.env.get").map(event=>event.call);
      const rule = reads.filter(c=>c.args[0].value==="TRAVIS");
      expect(rule).toHaveLength(1);
      expect(rule[0].origin.sourceFile).toBe(join(callerDirectory,"node_modules/ci-info/index.js"));
      const host = reads.filter(c=>c.args[0].value==="STATUS_HOST");
      expect(host).toHaveLength(active && updated ? 1 : 0);
      if (host.length) {
        expect(host[0].origin.sourceFile).toBe(adapter);
        expect(events.findIndex(e=>e.call===host[0])).toBeLessThan(events.findIndex(e=>e.call.operation==="net.connect"));
      }
      const network = events.filter(e=>e.kind==="call" && e.call.operation.startsWith("net."));
      if (!active || !updated) {
        expect(network).toHaveLength(0);
        expect(isExecutionBoundary(completion)).toBe(false);
        outcomes.push(active ? "detected" : "disabled");
        continue;
      }
      if (local === false) {
        expect(network.map(e=>e.call.operation)).toEqual(["net.connect"]);
        expect(network[0].call.origin.sourceFile).toBe(helper);
        expect(completion).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
        expect(completion.message).toMatch(/canonical IPv4/);
        outcomes.push("dns");
        continue;
      }
      expect(network.map(e=>e.call.operation)).toEqual([
        "net.connect","net.socket.setTimeout","net.socket.initiate","net.socket.submit"
      ]);
      const connect = network[0].call, submit = network[3].call;
      expect(connect.origin.sourceFile).toBe(helper);
      expect(connect.origin.activation.parent.sourceFile).toBe(adapter);
      expect(submit.origin.scheduledBy.activation).toBe(connect.origin.activation);
      expect(submit.receiver).toBe(socketOf(events));
      const facts = context.value.knowledge;
      for (const [i,expected] of [ESString("127.0.0.1"),ESNumber(23053),ESNumber(4)].entries()) {
        expect(resolveBoolean(strictEquality(submit.args[i],expected,facts),facts)).toBe(true);
      }
      const state = phase(submit.receiver,context);
      if (isExecutionBoundary(completion)) expect(completion.message).toMatch(/immediate submission failure/);
      else expect(state.completionPending.value).toBe(true);
      outcomes.push(state.phase.value);
    }
    expect(outcomes.sort()).toEqual(updated ? ["disabled","dns","submission-failed","submitted"] : ["detected","disabled"]);
  }
  expect(origins[0]).not.toBe(origins[1]);
},90000);
