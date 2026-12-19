import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { Undefined } from "../src/types";
import { compareModule } from "./commonjs/oracle";

for (const source of [
  '"use strict";module.exports=arguments.length===5 && arguments[0]===exports && arguments[1]===require && arguments[2]===module && arguments[3]===__filename && arguments[4]===__dirname;',
  'function f(x){arguments[0]=9;return x===undefined && arguments.length===0;}module.exports=f();',
  'function f(x=arguments[0]){return x===undefined && arguments.length===1;}module.exports=f(undefined);',
  'function f(x){ "use strict";const a=arguments;return eval("arguments")===a && arguments[0]===7;}module.exports=f(7);',
  'function f(x=1) {arguments[0]=7;return x===3 && arguments[0]===7;}module.exports=f(3);',
  'function f(a,b){"use strict";const r=arguments;r[0]=5;b=9;return a===1 && r[1]===2 && arguments===r && r[2]===3;} module.exports=f(1,2,3);',
  'function f(a=4,b=arguments){a=8;return b===arguments && arguments[0]===undefined && b.length===1 && 0 in b && !(1 in b);} module.exports=f(undefined);',
  'function f(){const a=arguments;a.length=0;a[5]="late";return a.length===0 && a[0]===1 && a[5]==="late";} module.exports=f(1);',
  'function f(){return arguments;} const x=f(1),y=f(1);x[0]=8;module.exports=x!==y && y[0]===1 && x[0]===8 && !Array.isArray(x) && x instanceof Object;',
  'function f(){return Object.prototype.toString.call(arguments)==="[object Arguments]" && arguments.hasOwnProperty("length") && arguments.hasOwnProperty(0);}module.exports=f(1);',
  'function f(){return (()=>arguments)();} module.exports=f.call({},7)[0]===7 && f.bind(null,4)(3)[1]===3;',
  'function f(a=()=>arguments){var arguments;const same=a()===arguments;arguments=3;return same&&a()!==3;}module.exports=f();',
  'function f(a=()=>arguments){let arguments=2;return arguments===2 && a().length===0;} module.exports=f();',
  'function f(a=arguments){function arguments(){return 4;}return arguments()===4 && a.length===0;}module.exports=f();',
  'function f(x){ "use strict"; var argumentsAlias=arguments; argumentsAlias[0].v=2;return x.v===2;}module.exports=f({v:1});',
  'function F(){this.args=arguments;}module.exports=new F(2,3).args[1]===3;',
  'function f(){return arguments[2]===undefined && ("2" in arguments)===false;}module.exports=f("a");'
]) test(source,()=>expect(compareModule(source).loaded).toMatchObject({value:true}));

test("branch-dependent writes preserve both argument identities and the original parameter",()=>{
  const [done,after]=evaluateCode(`
    function f(x){"use strict";const a=arguments;
      if(flag){a[0]=7;a[2]=3;a.length=1;}else x=4;
      return ()=>flag ? x===2 && a[0]===7 && arguments[2]===3 && a.length===1 :
        x===4 && a[0]===2 && !(2 in a) && arguments.length===2;
    }
    const read=f(2,8),proof=read();
    const unknown=(function(){if(flag)arguments[0]=9;return arguments[0]===9;})(0);
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
  expect(after.value.scope.unknown).toMatchObject({value:undefined});
});

for(const expression of ["arguments.callee","arguments.callee=3","Object.keys(arguments)","delete arguments[0]","const [x]=arguments","f(...arguments)"]) {
  test("unsupported "+expression+" retains the completed sibling",()=>{
    const [done]=evaluateCode(`
      function f(){"use strict";if(flag){${expression};}return arguments[0];}
      const result=f(7);
    `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean()}));
    if(!isForkedCompletion(done)) throw new Error("expected branch");
    expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    expect(done.alternate[1].value.scope.result).toMatchObject({value:7});
  });
}
