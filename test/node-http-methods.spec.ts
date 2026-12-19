import { execFileSync } from "child_process";
import { createHTTPModel, evaluateCode, nodeInitialExecutionContext } from "../src";
import { getArrayElements } from "../src/execution-context/Heap";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ArrayValue } from "../src/array/Array";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { Undefined } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

test("HTTP method names, ordering and mutable alias behavior agree with pinned Node",()=>{
  const source=`
    const names=http.METHODS;
    const snapshot=names.slice();
    names[0]="CHANGED";
    const visible=http.METHODS[0]==="CHANGED";
    http.METHODS=[];
    const proof=visible && names!==http.METHODS && names.length===snapshot.length;
  `;
  const expected=JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,["-e",
    'const http=require("node:http");'+source+'process.stdout.write(JSON.stringify({snapshot,proof}));'],
    {encoding:"utf8",env:{},timeout:10000}));
  expect(expected.proof).toBe(true);
  const initial=setVariablesInScope(nodeInitialExecutionContext,{http:createHTTPModel().module});
  const [done,after]=evaluateCode(source,initial);
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
  expect(getArrayElements(after.value.scope.snapshot as ArrayValue,after)!.map(x=>(x as {value:string}).value))
    .toEqual(expected.snapshot);
});

test("method writes preserve earlier state, symbolic alternatives and independent launches",()=>{
  const http=createHTTPModel().module, fresh=createHTTPModel().module;
  const before=setVariablesInScope(nodeInitialExecutionContext,{http,fresh,flag:ESBoolean()});
  const [done,after]=evaluateCode(`
    const alias=http.METHODS;
    if(flag)alias[0]="custom";
    const proof=alias===http.METHODS && fresh.METHODS!==alias && fresh.METHODS[0]==="ACL" &&
      (flag?http.METHODS[0]==="custom":http.METHODS[0]==="ACL");
    const unknown=alias[0]==="ACL";
  `,before);
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
  expect(after.value.scope.unknown).toMatchObject({value:undefined});
  const [old,prior]=evaluateCode("const original=http.METHODS[0];",before);
  expect(old).toBe(Undefined);
  expect(prior.value.scope.original).toMatchObject({value:"ACL"});
});
