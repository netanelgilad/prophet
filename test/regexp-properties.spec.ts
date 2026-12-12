import { evaluateCode, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { Undefined, WithProperties } from "../src/types";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { getProperties } from "../src/execution-context/Heap";
import { compareModule } from "./commonjs/oracle";

for(const source of [
  'const a=/x/, b=/x/;a.tag=5;const c=a;c.tag+=1;module.exports=a.tag===6 && b.tag===undefined && "tag" in a && !("tag" in b);',
  'const a=new RegExp("(x)","g");a[0]=true;a.meta={n:1};module.exports=a[0]&&a.meta.n===1 && a.exec("ax")[1]==="x" && a.lastIndex===2;',
  'const r=/x/g;r.extra="!";module.exports="x".replace(r,()=>r.extra)==="!" && "axb".split(r)[1]==="b";',
  'const r=/x/; Object.prototype.extra=3;const before=r.extra;r.extra=4;module.exports=before===3&&r.extra===4&&Object.prototype.extra===3;'
]) test(source,()=>expect(compareModule(source).loaded).toMatchObject({value:true}));

test("conditional RegExp annotations keep snapshot, presence and alias identity",()=>{
  const [,before]=evaluateCode("const r=/x/;const alias=r;",setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  const [done,after]=evaluateCode(`
    if(flag)alias.note="added";
    const present="note" in r;
    const proof=flag ? present && r.note==="added" : !present && r.note===undefined;
  `,before);
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
  expect(after.value.scope.present).toMatchObject({value:undefined});
  expect(getProperties(before.value.scope.r as WithProperties,before)).not.toHaveProperty("note");
});

for(const code of ['r.source="z"','r.exec=1','r.flags=3','r.global=false','r.compile=1','r.__proto__={}',
  'RegExp.prototype.extra=3','r.hasIndices','r.unicodeSets','r.dotAll','Object.keys(r)']) {
  test("reserved and descriptor guards "+code,()=>{
    const [done]=evaluateCode("const r=/x/;"+code+";",nodeInitialExecutionContext);
    expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  });
}
