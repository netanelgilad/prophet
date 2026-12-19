import {evaluateCode, nodeInitialExecutionContext} from "../src";
import {setVariablesInScope} from "../src/execution-context/ExecutionContext";
import {getArrayElements} from "../src/execution-context/Heap";
import {Array as ESArray} from "../src/array/Array";
import {ESBoolean} from "../src/boolean/ESBoolean";
import {Any, Undefined} from "../src/types";
import {assertPinnedNode, compareModule} from "./commonjs/oracle";

beforeAll(assertPinnedNode);

test("sparse growth uses stored keys instead of copying every hole",()=>{
  const a=ESArray<Any>([]);
  const initial=setVariablesInScope(nodeInitialExecutionContext,{a});
  const [done,after]=evaluateCode("a[4096]=1;",initial);
  expect(done).toBe(Undefined);
  expect(getArrayElements(a,after)===undefined).toBe(true);
  expect(getArrayElements(a,initial)).toEqual([]);
});

for(const length of [4096,4097,2147483648,4294967295]) {
  test("sparse length, stored undefined and truncation at "+length,()=>{
    const source=`
      const a=[7]; const alias=a;
      const assigned=(a.length=${length});
      const hole=!(${length-1} in alias);
      alias[${length-1}]=undefined;
      const before=alias.length===assigned && ${length-1} in a && a[0]===7;
      a.length=1;
      module.exports=hole && before && alias.length===1 && !(${length-1} in alias) && a[0]===7;
    `;
    expect(compareModule(source).loaded).toMatchObject({value:true});
  });
}

test("maximum index growth, non-index keys and joined truncation",()=>{
  const source=`
    const a=[];
    a[4294967295]=7;
    const initial=a.length;
    if(flag)a[4294967294]=8;
    const before=flag?a.length===4294967295 && a[4294967294]===8
      : a.length===0 && !(4294967294 in a);
    a.length=0;
    const proof=initial===0 && before && a[4294967295]===7 && !(4294967294 in a);
  `;
  for(const flag of [false,true])expect(compareModule("const flag="+flag+";"+source+"module.exports=proof;").loaded)
    .toMatchObject({value:true});
  const [done,ctx]=evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});
