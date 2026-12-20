import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { ExecutionContext, setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { opaqueReference, registerOpaquePrototype } from "../src/execution-context/opaque-reference";
import { createHTTPModel } from "../src/node/http";
import { ESObject } from "../src/Object";
import { getObjectPrototype } from "../src/Object/prototype";
import { Any, Undefined, WithProperties } from "../src/types";
import { assertPinnedNode, nodeModuleObservation, withModuleFixture } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

for (const [name, reserved] of [["IncomingMessage","headers"],["ServerResponse","headersSent"]]) {
  const prelude = 'const first=Object.create(C.prototype),app=Object.create(first),target={old:7};';
  function run(body: string, inputs: Record<string, Any> = {}) {
    const C = createHTTPModel().module.properties[name];
    return evaluateCode(prelude+body, setVariablesInScope(nodeInitialExecutionContext, { C, ...inputs }));
  }
  function native(body: string) {
    withModuleFixture('const C=require("node:http").'+name+';'+prelude+body+'module.exports=proof;', file=>{
      expect(nodeModuleObservation(file)).toEqual({kind:"return",value:{type:"boolean",value:true}});
    });
  }
  test(name+" pinned four native levels before Object.prototype",()=>{
    const mid=name==="IncomingMessage"?'require("node:stream").Readable':'require("node:http").OutgoingMessage';
    native('const get=Object.getPrototypeOf;const firstNative=get(C.prototype),stream=get(firstNative),events=get(stream);'+
      'const proof=firstNative==='+mid+'.prototype && stream===require("node:stream").prototype && '+
      'events===require("node:events").prototype && get(events)===Object.prototype && get(Object.prototype)===null;');
  });
  test(name+" counts hidden levels in the existing limit",()=>{
    const C=createHTTPModel().module.properties[name] as WithProperties;
    let parent=C.properties.prototype;
    for(let depth=1;depth<=124;depth++){
      parent=Object.assign(ESObject(),{prototype:parent});
      if(depth<123)continue;
      const [result]=evaluateCode("Object.setPrototypeOf({},parent);",setVariablesInScope(nodeInitialExecutionContext,{parent}));
      if(depth===123)expect(result===Undefined).toBe(true);
      else expect(result).toMatchObject({kind:"budget"});
    }
  });
  for (const body of [
    'app.answer=42;const same=Object.setPrototypeOf(target,app);target.label=1;'+
      'const proof=same===target && Object.getPrototypeOf(same)===app && target.old===7 && target.answer===42 && '+
      'target.label===1 && target.constructor===C && target instanceof C && !("label" in app);',
    'const same=Object.setPrototypeOf(target,C.prototype);const linked=Object.getPrototypeOf(target)===C.prototype;'+
      'Object.setPrototypeOf(target,null);const proof=linked && same===target && Object.getPrototypeOf(target)===null;',
    'Object.setPrototypeOf(target,app);let caught=false;try{Object.setPrototypeOf(first,target);}'+
      'catch(e){caught=e instanceof TypeError;}const proof=caught && Object.getPrototypeOf(first)===C.prototype && target instanceof C;'
  ]) test(name+" ordinary parent identity, own fields and cycle semantics "+body,()=>{
    native(body);
    const [done,ctx]=run(body);
    expect((done as any).kind).toBeUndefined();
    expect(done===Undefined).toBe(true);
    expect(ctx.value.scope.proof).toMatchObject({value:true});
  });
  test(name+" conditional cycle leaves both chains intact",()=>{
    const body='const child=Object.create(target);let caught=false;'+
      'try{Object.setPrototypeOf(target,flag?child:app);}catch(e){caught=e instanceof TypeError;}'+
      'const proof=flag?caught && Object.getPrototypeOf(target)===Object.prototype : !caught && Object.getPrototypeOf(target)===app;';
    for(const flag of [true,false])native("const flag="+flag+";"+body);
    const [done,ctx]=run(body,{flag:ESBoolean()});
    expect(done===Undefined).toBe(true);
    expect(ctx.value.scope.proof).toMatchObject({value:true});
  });
  for(const action of ["target."+reserved, "target."+reserved+"=0", '"'+reserved+'" in target',
    "Object.getPrototypeOf(C.prototype)","Object.setPrototypeOf(C.prototype,null)"]) {
    test(name+" does not expose a native link or descriptor via "+action,()=>{
      const [result]=run("Object.setPrototypeOf(target,app);if(flag){"+action+";}else{target.label=1;}",{flag:ESBoolean()});
      if(!isForkedCompletion(result))throw Error("expected guarded branch");
      expect(result.consequent[0]).toMatchObject({kind:"unsupported"});
      expect(result.alternate[0]===Undefined).toBe(true);
    });
  }
  for(const change of ["copy","opaque","raw","heap","override getter","constructor","object tail"]) {
    test(name+" rejects untrusted "+change,()=>{
      const C=createHTTPModel().module.properties[name] as WithProperties;
      const p=C.properties.prototype as WithProperties;
      const target=ESObject();
      const heap=new Map(nodeInitialExecutionContext.value.heap!);
      let parent=p,reads=0;
      if(change==="copy")parent={...p};
      if(change==="opaque"){
        parent=opaqueReference({...p});
        registerOpaquePrototype(parent,["constructor"],()=>true);
      }
      if(change==="raw")Object.defineProperty(p,"prototype",{get(){reads++;return target;}});
      if(change==="constructor")p.properties["constructor"]=ESObject();
      if(change==="heap")heap.set(p,{properties:p.properties,functionPrototype:target});
      if(change==="override getter")heap.set(p,{properties:p.properties,get functionPrototype(){reads++;return target;}});
      if(change==="object tail")heap.set(getObjectPrototype() as WithProperties,{properties:{},functionPrototype:ESObject()});
      const initial=ExecutionContext({...nodeInitialExecutionContext.value,heap});
      const [result]=evaluateCode("Object.setPrototypeOf(target,parent);",setVariablesInScope(initial,{target,parent}));
      expect(reads).toBe(0);
      expect((result as any).kind).toBe("unsupported");
    });
  }
}
