import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESString } from "../src/string/String";
import { selectValue } from "../src/symbolic";
import { ESNumber, isThrownValue, Undefined } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
for (const base of ["undefined","null"]) {
  for (const expression of ["base().missing","base().missing(arg())","base()[key()]",
    "base()[key()](arg())","base()[Symbol.iterator](arg())","typeof base()[key()]","new (base()[key()])(arg())"]) {
    test(base+" read and abrupt order for "+expression,()=>{
      const trace=expression.includes("key()")?"bkf":"bf";
      expect(compareModule(`
        let trace="",ok=false;
        function base(){trace+="b";return ${base};}
        function key(){trace+="k";return {toString(){trace+="c";throw 1;},valueOf(){trace+="v";}};}
        function arg(){trace+="a";}
        try{${expression};}catch(e){
          const p=Object.getPrototypeOf(e);
          ok=e instanceof TypeError && e instanceof Error && e.name==="TypeError" &&
            p===TypeError.prototype && Reflect.getPrototypeOf(p)===Error.prototype &&
            e.constructor===TypeError && typeof e.message==="string";
        }finally{trace+="f";}
        module.exports=ok && trace==="${trace}";
      `).loaded).toMatchObject({value:true});
    });
  }
}

test("a throwing key expression wins and the saved base is not reread",()=>{
  expect(compareModule(`
    let x=null,n=0;
    function fail(){n++;throw 7;}
    function change(){x={p:1};return "p";}
    try{x[fail()]();}catch(e){n+=e;}
    try{x[change()];}catch(e){if(e instanceof TypeError)n++;}
    module.exports=n===9 && x.p===1;
  `).loaded).toMatchObject({value:true});
});

test("the intrinsic TypeError is fresh and independent of a shadowing binding",()=>{
  expect(compareModule(`
    const T=TypeError;
    function run(TypeError){try{null.x;}catch(e){return e;}}
    const a=run(function(){}),b=run(null);
    module.exports=a!==b && a.constructor===T && Object.getPrototypeOf(b)===T.prototype;
  `).loaded).toMatchObject({value:true});
});

for (const key of [ESNumber(),ESString(),{}]) test("unknown keys require no conversion on a null base",()=>{
  const [done]=evaluateCode("null[key];",setVariablesInScope(nodeInitialExecutionContext,{key}));
  if(!isThrownValue(done))throw Error("Expected guest throw");
  expect(done.value).toMatchObject({properties:{message:{type:"string",value:undefined}}});
});

test("a selected method keeps its receiver and only evaluates arguments after successful lookup",()=>{
  const [done,after]=evaluateCode(`
    let n=0,ok=false;
    const x=flag?null:{value:4,m(a){return this.value+a;}};
    function key(){n++;return "m";}
    try{ok=x[key()](++n)===6 && !flag;}catch(e){ok=flag && e instanceof TypeError;}
    const proof=ok && (flag?n===1:n===2);
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
});

test("unclassified embedding values retain a stopped branch beside a catchable nullish read",()=>{
  const [done]=evaluateCode(`
    const x=flag?unknown:undefined;let caught=false;
    try{x.p;}catch(e){caught=Object.getPrototypeOf(e)===TypeError.prototype;}
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),unknown:{}}));
  if(!isForkedCompletion(done))throw Error("Expected a guarded result");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.caught).toMatchObject({value:true});
});

for (const key of [ESString(),ESNumber(),{},ESBoolean(true)]) {
  test("an unsupported computed read preserves the caught nullish sibling",()=>{
    const [done]=evaluateCode(`
      const x=flag?null:{};let caught=false;
      try{x[key];}catch(e){caught=e instanceof TypeError;}
    `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),key}));
    if(!isForkedCompletion(done))throw Error("Expected both branches");
    expect(done.consequent[1].value.scope.caught).toMatchObject({value:true});
    expect(done.alternate[0]).toMatchObject({kind:"unsupported"});
  });
}

test("key alternatives need no dispatch after an unconditional nullish read",()=>{
  let key=ESNumber(0);
  for(let i=1;i<=20;i++) key=selectValue(ESBoolean(),key,ESNumber(i)) as typeof key;
  const [done]=evaluateCode("null[key];",setVariablesInScope(nodeInitialExecutionContext,{key}));
  expect(isThrownValue(done)).toBe(true);
});
