import {evaluateCode, nodeInitialExecutionContext} from "../src";
import {setVariablesInScope} from "../src/execution-context/ExecutionContext";
import {getArrayElements, getPropertyKeys} from "../src/execution-context/Heap";
import {Array as ESArray} from "../src/array/Array";
import {ESBoolean} from "../src/boolean/ESBoolean";
import {Any, Undefined} from "../src/types";
import {assertPinnedNode, compareModule} from "./commonjs/oracle";

beforeAll(assertPinnedNode);

test("sparse growth uses stored keys instead of copying every hole",()=>{
  const a=ESArray<Any>([]);
  const initial=setVariablesInScope(nodeInitialExecutionContext,{a});
  const [done,after]=evaluateCode("a[65536]=1;",initial);
  expect(done).toBe(Undefined);
  expect(getArrayElements(a,after)===undefined).toBe(true);
  expect(getArrayElements(a,initial)).toEqual([]);
});

for(const length of [4096,4097,65536,65537,2147483648,4294967295]) {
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

for (const index of [4096,65535,65536,4294967294]) {
  test("reverse and push after sparse truncation at "+index,()=>{
    const source=`
      const a=[1,2];const alias=a;a.label="ok";a[${index}]=3;
      a.length=2;
      const same=a.reverse()===alias;
      module.exports=same && a.push(4)===3 && alias[0]===2 && alias[1]===1 &&
        alias[2]===4 && alias.label==="ok" && !(${index} in a);
    `;
    expect(compareModule(source).loaded).toMatchObject({value:true});
  });
}

test("moderate growth still supports vector operations before shrinking",()=>{
  expect(compareModule(`
    const a=[1];a[65535]=2;a.reverse();
    module.exports=a[0]===2 && !(1 in a) && a[65535]===1;
  `).loaded).toMatchObject({value:true});
});

test("truncation preserves holes, own undefined, values and conditional key order through vector writes",()=>{
  const a=ESArray<Any>([]);
  const initial=setVariablesInScope(nodeInitialExecutionContext,{a,flag:ESBoolean()});
  const [done,after]=evaluateCode(`
    if(flag){a.z=1;a.b=2;}else{a.b=2;a.z=1;}
    a[0]=undefined;a[2]=flag?3:4;a[65536]=1;
    a.length=3;a.reverse();a.push(8);
    const proof=(flag?a[0]===3:a[0]===4) && !(1 in a) &&
      2 in a && a[2]===undefined && a[3]===8 && a.z===1 && a.b===2;
  `,initial);
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
  expect(getArrayElements(a,initial)).toEqual([]);
  expect(getPropertyKeys(a,after)).toMatchObject({
    kind:"choice",consequent:{keys:["0","2","3","length","z","b"]},
    alternate:{keys:["0","2","3","length","b","z"]}
  });
});

for (const setup of ["a[65536]=1;", "if(flag)a[1]=undefined;a[65536]=1;a.length=2;"]) {
  test("unresolved layout stops reverse before mutation: "+setup,()=>{
    const a=ESArray<Any>([]);
    const initial=setVariablesInScope(nodeInitialExecutionContext,{a,flag:ESBoolean()});
    const [done,after]=evaluateCode("let caught=false;"+setup+"try{a.reverse();}catch(e){caught=true;}",initial);
    expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    expect(after.value.scope.caught).toMatchObject({value:false});
    expect(getArrayElements(a,after)).toBeUndefined();
  });
}

test("path knowledge can distinguish a retained hole from own undefined on shrink",()=>{
  const [done,after]=evaluateCode(`
    const a=[];if(flag)a[1]=undefined;a[65536]=3;
    let proof;
    if(flag){a.length=2;a.reverse();proof=0 in a && a[0]===undefined;}
    else{a.length=2;a.reverse();proof=!(0 in a);}
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
});
