import { execFileSync } from "child_process";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESString } from "../src/string/String";
import { Undefined } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

for(const source of [
  'const proof="abc"[0]==="a" && "abc"["1"]==="b" && "abc"[-0]==="a" && "abc"[3]===undefined;',
  'const proof="😀"[0]==="\\ud83d" && "😀"[1]==="\\ude00" && ""[0]===undefined;',
  'const proof="x"["-0"]===undefined && "x"["00"]===undefined && "x"["0.0"]===undefined;',
  'String.prototype[0]="inherited";const proof="q"[0]==="q" && ""[0]==="inherited";'
]) test("primitive indexed reads agree with pinned Node for "+source,()=>{
  expect(execFileSync(process.env.PROPHET_NODE_BINARY||process.execPath,
    ["--no-global-search-paths","-e",source+"process.stdout.write(String(proof))"],
    {encoding:"utf8",timeout:10000})).toBe("true");
  const [done,after]=evaluateCode(source,nodeInitialExecutionContext);
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
});

test("selected string and index share their condition without guessing the first unit",()=>{
  const [done,after]=evaluateCode(`
    const text=flag?"ab":"ba";
    const proof=text[flag?0:1]==="a";
    const unknown=text[0]==="a";
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
  expect(after.value.scope.unknown).toMatchObject({value:undefined});
});

test("an open character position does not imply absence",()=>{
  const [done]=evaluateCode('const x=flag?"q":open;const answer=x[0];',
    setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),open:ESString()}));
  if(!isForkedCompletion(done)) throw Error("expected an unfinished alternative");
  expect(done.consequent[1].value.scope.answer).toMatchObject({value:"q"});
  expect(done.alternate[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
});

test("known string segments supply characters only before the first unknown segment",()=>{
  const text=ESString([ESString(""),ESString("ab"),ESString(),ESString("tail")]);
  const [done,after]=evaluateCode('const first=text[1];const unknown=text[2];',
    setVariablesInScope(nodeInitialExecutionContext,{text}));
  expect(after.value.scope.first).toMatchObject({value:"b"});
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
});

test("index traversal stops when the segmented input exceeds the visit budget",()=>{
  const text=ESString(Array.from({length:4096},()=>ESString("")));
  const [done]=evaluateCode("text[0];",setVariablesInScope(nodeInitialExecutionContext,{text}));
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
});
