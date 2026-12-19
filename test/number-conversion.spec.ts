import {createHash} from "crypto";
import {readFileSync} from "fs";
import {evaluateCode, isForkedCompletion, nodeInitialExecutionContext} from "../src";
import {ESBoolean} from "../src/boolean/ESBoolean";
import {setVariablesInScope} from "../src/execution-context/ExecutionContext";
import {ESObject} from "../src/Object";
import {toPrimitiveSymbol} from "../src/Object/wellKnownSymbols";
import {ESString} from "../src/string/String";
import {Any, ESNumber, Undefined} from "../src/types";
import {assertPinnedNode, compareModule, compareModuleGraph} from "./commonjs/oracle";

beforeAll(assertPinnedNode);
function run(source:string, inputs: Record<string,Any>) {
  return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,inputs));
}

test("statuses 2.0.2 builds both numeric tables from its unchanged JSON keys",()=>{
  const hashes: Record<string,string>={
    "package.json":"dc2508da5568ba768d94b73126cd20a5df934bc0c651ad681022236484ca156c",
    "index.js":"96a0698e899f5889cf254d1f2e351f3253a37921c7f87269b0e87a497dec666a",
    "codes.json":"d2daa083f11600277bd2bf9823bb48ede916a5b0924d2991d6bc4ce331d5604b"
  };
  const files:Record<string,string>={"entry.cjs":`
    const status=require("statuses");
    module.exports=status.codes[0]===100 && status.code["not found"]===404 &&
      status.code.ok===200 && status(404)==="Not Found";
  `};
  for(const name of Object.keys(hashes)){
    const path="node_modules/statuses/"+name;
    const source=readFileSync(path,"utf8");
    expect(createHash("sha256").update(source).digest("hex")).toBe(hashes[name]);
    files[path]=source;
  }
  expect(compareModuleGraph(files).loaded).toMatchObject({value:true});
});

for (const expression of [
  "Number()", "Number(undefined)", "Number(null)", "Number(false)", "Number(true)",
  'Number("")', 'Number("  404  ")', 'Number("-0")', 'Number("1e3")', 'Number("0b101")',
  'Number("0o10")', 'Number("0xFF")', 'Number("+0x10")', 'Number("42px")',
  'Number("-Infinity")', 'Number("1e400")', 'Number("1_0")', 'Number({})'
]) test("native numeric result including NaN and signed zero for "+expression,()=>{
  expect(compareModule("module.exports="+expression+";").loaded).toMatchObject({type:"number"});
});

for(const source of [
  `let log="";
   const a={valueOf(){log+="v";return this;},toString(){log+="s";return "37";}};
   const result=Number(a,log+="a");
   module.exports=result===37 && log==="avs";`,
  `let log="";
   const a={valueOf(){log+="v";throw 4;},toString(){log+="s";}};
   try{Number(a);}catch(e){module.exports=e===4 && log==="v";}`,
  `try{Number({valueOf(){return {};},toString(){return {};}});}
   catch(e){module.exports=e instanceof TypeError;}`,
  `const receiver={valueOf(){return 12;}};
   module.exports=Number.hasOwnProperty("length") && Number.length===1 && Number.name==="Number" &&
     Number.apply(receiver,["3"])===3 && Number.call(receiver)===0;`
]) test("observable Number conversion "+source,()=>{
  expect(compareModule(source).loaded).toMatchObject({value:true});
});

test("symbolic boolean and string selections retain conversions and argument effects",()=>{
  const [done,ctx]=run(`
    let trace="";
    const obj={valueOf(){trace+="v";return flag?"404":this;},toString(){trace+="s";return "200";}};
    const code=Number(obj);
    const bit=Number(flag);
    const proof=flag ? code===404 && bit===1 && trace==="v" : code===200 && bit===0 && trace==="vs";
    const unknown=code===404;
    const open=Number(text);
  `,{flag:ESBoolean(),text:ESString()});
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  expect(ctx.value.scope.unknown).toMatchObject({value:undefined});
  expect(ctx.value.scope.open).toMatchObject({type:"number",value:undefined,expression:{operator:"ToNumber"}});
});

for(const [label,input] of [
  ["symbol hook",Object.assign(ESObject(),{wellKnownSymbols:new Map([[toPrimitiveSymbol,ESNumber(1)]])})],
  ["unknown method",ESObject({valueOf:{}})],
  ["unmodeled method",ESObject({valueOf:{type:"function"}})], ["unknown kind",{}], ["BigInt",{type:"bigint"}]
] as [string,Any][])test("Number preserves supported sibling beside "+label,()=>{
  const [done]=run(`
    let result;
    try{result=Number(flag?input:"42");}catch(e){result=-1;}
  `,{flag:ESBoolean(),input});
  if(!isForkedCompletion(done))throw Error("expected partial result");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.result).toMatchObject({value:42});
});

test("recursive conversion stops while finite reentry remains available",()=>{
  const [done]=run(`
    const o={valueOf(){return Number(o);}};
    const result=Number(flag?o:{valueOf(){return Number("7");}});
  `,{flag:ESBoolean()});
  if(!isForkedCompletion(done))throw Error("expected budget split");
  expect(done.consequent[0]).toMatchObject({kind:"budget"});
  expect(done.alternate[1].value.scope.result).toMatchObject({value:7});
});

test("conversion does not invent a result for a partial array or function model",()=>{
  for (const expression of ["[]","function(){}"]) {
    const [done]=run("Number("+expression+");",{});
    expect(done).toMatchObject({kind:"unsupported"});
  }
});

test("an opaque conversion method stops before fallback, beside a known non-callable",()=>{
  const [done]=run(`
    let called=false;
    const n=Number({valueOf:flag?opaque:3,toString(){called=true;return "5";}});
  `,{flag:ESBoolean(),opaque:{}});
  if(!isForkedCompletion(done))throw Error("expected guarded method");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.consequent[1].value.scope.called).toMatchObject({value:false});
  expect(done.alternate[1].value.scope.called).toMatchObject({value:true});
  expect(done.alternate[1].value.scope.n).toMatchObject({value:5});
});
