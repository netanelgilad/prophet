import {evaluateCode,isForkedCompletion,nodeInitialExecutionContext} from "../src";
import {ESBoolean} from "../src/boolean/ESBoolean";
import {setVariablesInScope} from "../src/execution-context/ExecutionContext";
import {resolveBoolean} from "../src/symbolic";
import {TESBoolean,Undefined} from "../src/types";
import {assertPinnedNode,compareModule} from "./commonjs/oracle";

beforeAll(assertPinnedNode);

for(const [title,source] of [
  ["primitive and prototype",`
    const p=Boolean.prototype,read=p.valueOf;
    module.exports=p.valueOf()===false && true.valueOf()===true && false.valueOf()===false &&
      true.valueOf===read && read.length===0 && read.name==="valueOf" && read.prototype===undefined;
  `],
  ["sloppy boxes preserve their own slots",`
    function box(){this.mark=1;return this;}
    const a=box.call(true),b=box.call(false);
    module.exports=a!==b && a.mark===1 && a.valueOf() && !b.valueOf() &&
      Boolean.prototype.valueOf.call(a) && !Boolean.prototype.valueOf.apply(b,[]);
  `],
  ["receiver checks follow argument evaluation",`
    const read=Boolean.prototype.valueOf;
    let n=0,caught=0;
    try{read.call({},++n);}catch(e){if(e instanceof TypeError)caught++;}
    try{read.call(0);}catch(e){if(e instanceof TypeError)caught++;}
    try{read.call(null);}catch(e){if(e instanceof TypeError)caught++;}
    try{new read();}catch(e){if(e instanceof TypeError)caught++;}
    module.exports=caught===4 && n===1 && read.call(true,++n) && n===2;
  `]
])test("Boolean.prototype.valueOf "+title,()=>{
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

test("a symbolic Boolean remains the same decision after unboxing",()=>{
  const [done,ctx]=evaluateCode(`
    function f(){return this.valueOf();}
    const result=f.call(flag);
    const proof=flag ? result && flag.valueOf() : !result && !flag.valueOf();
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  expect(resolveBoolean(ctx.value.scope.result as TESBoolean)).toBeUndefined();
});

test("an unknown receiver cannot erase the valid alternative",()=>{
  const [done]=evaluateCode('const result=Boolean.prototype.valueOf.call(flag?Math:true);',
    setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  if(!isForkedCompletion(done))throw Error("Expected an unsupported receiver");
  expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(done.alternate[1].value.scope.result).toMatchObject({value:true});
});

test("boxed receiver writes stay local while ordinary Boolean misses follow Object.prototype",()=>{
  const source=`
    function box(){this.mark=7;return this;}
    const wrapper=box.apply(true);
    const noLeak=true.mark===undefined && false.mark===undefined && wrapper.mark===7;
    Object.prototype.inheritedTag=3;
    module.exports=noLeak && true.inheritedTag===3 && wrapper.inheritedTag===3;
  `;
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

test("Boolean tags follow private slots and do not transfer to inheritors",()=>{
  expect(compareModule(`
    const tag=Object.prototype.toString;
    function box(){return this;}
    function F(){} F.prototype=Boolean.prototype;
    module.exports=tag.call(true)==="[object Boolean]" && tag.call(Boolean.prototype)==="[object Boolean]" &&
      tag.call(box.call(false))==="[object Boolean]" && tag.call(new F())==="[object Object]";
  `).loaded).toMatchObject({value:true});
});
