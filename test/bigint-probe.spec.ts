import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESObject } from "../src/Object";
import { toPrimitiveSymbol } from "../src/Object/wellKnownSymbols";
import { ESNumber } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

for (const source of [
  `const C=BigInt,read=typeof C==="function" ? C.prototype.valueOf : null;
    module.exports=C.name==="BigInt" && C.length===1 && C.prototype.constructor===C &&
      typeof read==="function" && read===BigInt.prototype.valueOf && read.length===0 && read.name==="valueOf";`,
  `const C=BigInt, p=C.prototype, read=p.valueOf;
    let hits=0;
    function bad(x){try{read.call(x);}catch(e){if(e instanceof TypeError)hits++;}}
    bad(p);bad(C);bad(read);bad(null);bad(undefined);bad(true);bad("");bad(1);bad({});
    module.exports=hits===9;`,
  `let calls=0;
    const x={valueOf(){calls+=10;return 1;}};
    try{new BigInt((calls++,x));}catch(e){if(e instanceof TypeError)calls++;}
    try{new BigInt.prototype.valueOf();}catch(e){if(e instanceof TypeError)calls++;}
    module.exports=calls===3;`,
  `let hits=0;
    function bad(x,Type){try{BigInt(x);}catch(e){if(e instanceof Type)hits++;}}
    bad(null,TypeError);bad(undefined,TypeError);bad(NaN,RangeError);
    bad(Infinity,RangeError);bad(-Infinity,RangeError);bad(0.5,RangeError);
    module.exports=hits===6;`,
  `let order="";
    try{BigInt({valueOf(){order+="v";return {};},toString(){order+="s";return 0.5;}});}
    catch(e){if(e instanceof RangeError)order+="r";}
    try{BigInt({valueOf(){throw 12;}});}catch(e){if(e===12)order+="t";}
    module.exports=order==="vsrt";`
]) test("native BigInt feature or invalid input: "+source.slice(0,48),()=>{
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

function run(source:string){
  const hooked=ESObject();
  hooked.wellKnownSymbols=new Map([[toPrimitiveSymbol,ESBoolean(true)]]);
  return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,{
    flag:ESBoolean(),opaque:{},unknown:ESNumber(),hooked,exotic:{type:"bigint"} as any
  }));
}

for(const operation of [
  'C(0)','C(true)','C("42")','C("not-an-integer")','C(unknown)','C(opaque)','C(exotic)','C(hooked)',
  'C.asIntN', 'p.toString','read.call(opaque)','read.call(exotic)',
  'C.prototype={}','C.name="other"','C.call=null','p.valueOf=null','p.constructor=0',
  'read.name=1','read.call=1','read.prototype=1','delete p.valueOf','delete C.name',
  'Object.defineProperty(p,"valueOf",{value:0})','Object.keys(p)','Object.getOwnPropertyDescriptor(C,"prototype")',
  'F.prototype=p;new F()', 'F.prototype=C;new F()', 'F.prototype=read;new F()'
]) test("BigInt boundary retains the unmodified sibling: "+operation,()=>{
  const [done]=run(`
    const C=BigInt,p=C.prototype,read=p.valueOf;
    let hit=0;function F(){hit++;}
    if(flag){try{${operation};}catch(e){hit++;}hit++;}
    const proof=hit===0 && read===BigInt.prototype.valueOf && C===p.constructor;
  `);
  if(!isForkedCompletion(done))throw Error("Expected a guarded BigInt operation");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.consequent[1].value.scope.hit).toMatchObject({value:0});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("ordinary conversion forks after its effect before an unsupported BigInt result",()=>{
  const [done]=run(`
    let hits=0;
    try{BigInt({valueOf(){hits++;return flag?1:0.5;}});}catch(e){if(e instanceof RangeError)hits++;}
    const proof=hits===2;
  `);
  if(!isForkedCompletion(done))throw Error("Expected conversion branches");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.consequent[1].value.scope.hits).toMatchObject({value:1});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("recursive BigInt coercion has a depth budget with recovery",()=>{
  const [done]=run(`
    const x={valueOf(){return BigInt(x);}};
    if(flag)BigInt(x);
    let proof=false;try{BigInt(null);}catch(e){proof=e instanceof TypeError;}
  `);
  if(!isForkedCompletion(done))throw Error("Expected recursion stop");
  expect(done.consequent[0]).toMatchObject({kind:"budget"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});
