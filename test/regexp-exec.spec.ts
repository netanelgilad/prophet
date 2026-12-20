import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { ESNumber, Undefined } from "../src/types";
import { ESString } from "../src/string/String";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { compareModule } from "./commonjs/oracle";

for(const source of [
  'const r=/(a)|(b)/g,m=r.exec("zba");module.exports=Array.isArray(m)&&m.length===3&&m.index===1&&m.input==="zba"&&m.groups===undefined&&m[0]==="b"&&m[1]===undefined&&m[2]==="b"&&r.lastIndex===2;',
  'const r=/a/g;const a=r.exec("baaa"),b=r.exec("baaa");module.exports=a!==b&&a.index===1&&b.index===2&&r.test("baaa")&&r.lastIndex===4&&r.exec("baaa")===null&&r.lastIndex===0;',
  'const r=/a/iy;const failed=r.exec("bA");r.lastIndex=1.9;module.exports=failed===null&&r.exec("bA")[0]==="A"&&r.lastIndex===2&&!r.test("bA")&&r.lastIndex===0;',
  'const r=/()/gy;r.lastIndex=1;module.exports=r.exec("a").index===1&&r.test("a")&&r.lastIndex===1;',
  'const r=/a/g;r.lastIndex=Infinity;const bad=r.exec("a");r.lastIndex=-3;module.exports=bad===null&&r.exec("a").index===0;',
  'const r=/a/g;r.lastIndex="2";const m=r.exec("aba");module.exports=m.index===2&&r.lastIndex===3;',
  'const r=/a/;let s="";const index={valueOf(){s+="i";return 2;}};r.lastIndex=index;const m=r.exec({toString(){s+="s";return "a";}});module.exports=s==="si"&&m.index===0&&r.lastIndex===index;',
  'const r=/x/g;let seen=false;try{r.exec.call({}, {toString(){seen=true;return "x";}});}catch(e){module.exports=e instanceof TypeError&&!seen;}',
  'const r=/a/g;r.lastIndex={valueOf(){r.lastIndex=7;throw "x";}};try{r.exec("a");}catch(e){module.exports=e==="x"&&r.lastIndex===7;}',
  'const f=/x/.exec;module.exports=f===RegExp.prototype.exec&&f.name==="exec"&&f.length===1&&f.call(/undefined/)[0]==="undefined";',
  'const m=/(a(b)?)+/.exec("aba");module.exports=m[0]==="aba"&&m[1]==="a"&&m[2]===undefined;',
  'const r=/a/g;r.lastIndex=5;module.exports=r.exec("a")===null&&r.lastIndex===0&&r.test("a");'
]) test(source,()=>expect(compareModule(source).loaded).toMatchObject({type:"boolean",value:true}));

test("index and input choices remain correlated with the result and the alias",()=>{
  const [value,context]=evaluateCode(`
    const r=/a/g,alias=r;
    r.lastIndex=flag?1:2;
    const m=r.exec(flag?"za":"aa");
    const proof=flag ? m.index===1 && alias.lastIndex===2 : m===null && alias.lastIndex===0;
    const unknown=alias.lastIndex===2;
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(value).toBe(Undefined);
  expect(context.value.scope.proof).toMatchObject({value:true});
  expect(context.value.scope.unknown).toMatchObject({value:undefined});
});

for(const expression of ['r.exec(text)','r.lastIndex=index;r.exec("a")','/a/m.exec("a")','/(a)\\2/.exec("aa")'])
  test("explicit unsupported "+expression,()=>{
    const [value]=evaluateCode('const r=/a/g;'+expression+';',setVariablesInScope(nodeInitialExecutionContext,{text:ESString(),index:ESNumber()}));
    expect(value).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  });

test("match metadata survives indexed mutation and remains independent across matches",()=>{
  expect(compareModule(`
    const r=/(a)/g;
    const a=r.exec("aaa"),b=r.exec("aaa");
    a[1]="changed";
    module.exports=a.index===0 && a.input==="aaa" && a[1]==="changed" &&
      b.index===1 && b[1]==="a" && r.lastIndex===2;
  `).loaded).toMatchObject({value:true});
});

for(const method of ["exec","test"]) for(const field of ["input","index"]) {
  test(method+" preserves a completed sibling after unclassified "+field+" conversion",()=>{
    const source='const r=/a/g;let visits=0;'+(field==="input"
      ? 'r.'+method+'({toString(){visits++;return flag?unknown:"a";}});'
      : 'r.lastIndex={valueOf(){visits++;return flag?unknown:0;}};r.'+method+'("a");')+
      'const finished=r.lastIndex===1;';
    const [done]=evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,
      {unknown:{type:"unclassified"},flag:ESBoolean()}));
    expect(done).toMatchObject({type:"ForkedCompletion",state:"partial"});
    if (!isForkedCompletion(done)) throw new Error("expected sibling paths");
    expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    expect(done.consequent[1].value.scope.visits).toMatchObject({value:1});
    expect(done.alternate[1].value.scope.finished).toMatchObject({value:true});
  });
}
