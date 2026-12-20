import { effectPaths, evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { boundedDate, validateDateMilliseconds } from "../src/date/Date";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { opaqueReference } from "../src/execution-context/opaque-reference";
import { ESObject } from "../src/Object";
import { ESNumber } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

test("ISO rendering matches Node across the TimeClip endpoints, leap days and extended years",()=>{
  const times=[-8640000000000000,-62167219200001,-62167219200000,-2203891200000,-86400001,
    -1000,-1.9,-0.9,0,1.9,999,1000,86399999,86400000,951782400001,253402300799999,
    253402300800000,8640000000000000];
  expect(compareModule(`
    const times=${JSON.stringify(times)}, values=[];
    for(let i=0;i<times.length;i++)values[i]=new Date(times[i]).toISOString();
    const iso=Date.prototype.toISOString;
    module.exports=iso===new Date(1).toISOString && iso.length===0 && iso.name==="toISOString" &&
      iso.call(new Date(-1))==="1969-12-31T23:59:59.999Z" &&
      iso.apply(new Date(1),[])==="1970-01-01T00:00:00.001Z" &&
      values.join(",")===${JSON.stringify(times.map(t=>new Date(t).toISOString()).join(","))};
  `).loaded).toMatchObject({value:true});
});

test("invalid numeric Dates have a NaN time value and ISO throws, while file timestamps remain validated",()=>{
  expect(compareModule(`
    function invalid(n) {
      const d=new Date(n);
      try{d.toISOString();}catch(e){
        return e instanceof RangeError && e.message==="Invalid time value" &&
          Number.isNaN(d.getTime()) && d.toUTCString()==="Invalid Date";
      }
      return false;
    }
    module.exports=invalid(0/0) && invalid(1/0) && invalid(-1/0) && invalid(8640000000000001) && invalid(-8640000000000001);
  `).loaded).toMatchObject({value:true});
  for(const n of [NaN,Infinity,8640000000000001])expect(()=>validateDateMilliseconds(n)).toThrow(/Date range/);
});

test("Date methods check genuine time slots and do not coerce borrowed receivers",()=>{
  expect(compareModule(`
    const iso=Date.prototype.toISOString;
    let n=0;
    const obj={valueOf(){n=-100;return 0;},getTime(){n=-100;return 0;}};
    try{iso.call(obj,++n);}catch(e){if(e instanceof TypeError)n++;}
    try{iso.call([]);}catch(e){if(e instanceof TypeError)n++;}
    try{iso.call(null);}catch(e){if(e instanceof TypeError)n++;}
    try{Date.prototype.toISOString();}catch(e){if(e instanceof TypeError)n++;}
    try{Date.prototype.getTime();}catch(e){if(e instanceof TypeError)n++;}
    try{Date.prototype.toUTCString.call(0);}catch(e){if(e instanceof TypeError)n++;}
    try{new iso(++n);}catch(e){if(e instanceof TypeError)n++;}
    try{new Date.prototype.getTime();}catch(e){if(e instanceof TypeError)n++;}
    module.exports=n===10;
  `).loaded).toMatchObject({value:true});
});

test("conditional invalid time preserves both call histories and the valid file alias",()=>{
  const [,ctx]=evaluateCode(`
    const d=new Date(flag?1.9:1/0), iso=Date.prototype.toISOString;
    let text="",caught=false;
    try{text=iso.call(d);}catch(e){caught=e instanceof RangeError;}
    const proof=flag?!caught && text===file.toISOString():caught && text==="";
  `, setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),file:boundedDate(1)}));
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  const paths=effectPaths(ctx.value.effects,ctx.value.knowledge);
  expect(paths.map(path=>path.events.filter(event=>event.call.operation==="Date.prototype.toISOString")
    .map(event=>event.kind).join(" ")).sort()).toEqual(["call return call return","call throw"]);
});

test("ISO guards discriminate unknown time slots from known incompatible objects",()=>{
  const [,ctx]=evaluateCode(`
    const d=flag?new Date(-1):{};
    let text="",caught=false;
    try{text=Date.prototype.toISOString.call(d);}catch(e){caught=e instanceof TypeError;}
    const proof=flag?!caught && text==="1969-12-31T23:59:59.999Z":caught && text==="";
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

for(const op of ["new Date(open)", "new Date('2024-01')", "new Date()", "iso.call(opaque)", "iso.call(unknown)",
  "iso.call(copy)", "iso.name='changed'", "iso.call=1", "iso.apply=1", "Date.prototype.toISOString=1",
  "delete Date.prototype.toISOString", "iso.bind", "new Date(0).setTime(1)"
]) test("Date ISO keeps supported siblings for "+op,()=>{
  const copy=Object.assign({},boundedDate(1));
  const [done]=evaluateCode(`
    const iso=Date.prototype.toISOString;
    if(flag){${op};}
    const proof=new Date(0).toISOString()==="1970-01-01T00:00:00.000Z";
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),open:ESNumber(),opaque:opaqueReference(ESObject()),unknown:{},copy}));
  if(!isForkedCompletion(done))throw Error("Expected a guarded completion");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("both sloppy and strict arguments objects lack Date slots",()=>{
  expect(compareModule(`
    function check(obj) {
      try{Date.prototype.toISOString.call(obj);}catch(e){return e instanceof TypeError;}
      return false;
    }
    function sloppy(){return check(arguments);}
    function strict(){'use strict';return check(arguments);}
    module.exports=sloppy() && strict();
  `).loaded).toMatchObject({value:true});
});
