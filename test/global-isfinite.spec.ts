import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESNumber } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
test("isFinite converts arguments and rejects NaN and either infinity",()=>{
  const source=`
    const f=isFinite;
    module.exports=f.length===1 && f.name==="isFinite" && f!==isNaN &&
       !f() && !f(undefined) && f(false) && f(null) && f("") && f("0x11") &&
       f(-0) && f(1e308) && !f(NaN) && !f(Infinity) && !f(-Infinity) &&
       !f("1px") && !f("1e309") && f.call(null,"42") && !f.apply({},["-Infinity"]);
  `;
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

test("ordered conversion, nested predicates, abrupt completion and symbols",()=>{
  const source=`
    let s="",n=0;
    const obj={valueOf(){s+="v";return this;},toString(){s+="s";return isNaN("x");}};
    const ok=isFinite(obj,s+="a");
    try {isFinite({valueOf(){throw 4;}});} catch(e){n+=e;}
    try {isFinite(Symbol.iterator);} catch(e){if(e instanceof TypeError)n++;}
    module.exports=ok && s==="avs" && n===5;
  `;
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

test("a known non-NaN may be infinite, while a free number stays unresolved",()=>{
  const [,ctx]=evaluateCode(`
    const x=flag?1:Infinity;
    const proof=isFinite(x)===flag && !isNaN(x) && isFinite(flag);
    const unknown=isFinite(input);
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),input:ESNumber()}));
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  expect(ctx.value.scope.unknown).toMatchObject({type:"boolean",value:undefined});
});

test("isFinite does not run uncertain conversion fallbacks",()=>{
  const [done]=evaluateCode(`
    let n=0;
    if(flag) isFinite({valueOf:unknown,toString(){n++;return "1";}}); else n=2;
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),unknown:{}}));
  if(!isForkedCompletion(done))throw Error("Expected a guarded completion");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.consequent[1].value.scope.n).toMatchObject({value:0});
  expect(done.alternate[1].value.scope.n).toMatchObject({value:2});
});
