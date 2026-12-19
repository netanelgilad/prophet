import { execFileSync } from "child_process";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESObject } from "../src/Object";
import { toPrimitiveSymbol } from "../src/Object/wellKnownSymbols";
import { ESString, TESString } from "../src/string/String";
import { Any, ESNumber, Undefined } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
function run(source:string, inputs:Record<string,Any>={}) {
  return evaluateCode(source,setVariablesInScope(nodeInitialExecutionContext,inputs));
}

test("charAt selects one UTF-16 code unit or empty string across positions and coercions",()=>{
  const calls:string[]=[];
  for(const text of ["","abc","a😀b","\ud800X\udfff","e\u0301","\0"]) {
    for(const pos of ["","undefined","null","false","true","0","-0","0.6","-0.6","-1.2","1","2.9","3","4",
      "NaN","Infinity","-Infinity","' 1 '","'0x2'","'bad'","{}","9007199254740991"]) {
      calls.push(JSON.stringify(text)+".charAt("+pos+")");
    }
  }
  const expected=JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["--no-global-search-paths","-e","process.stdout.write(JSON.stringify(["+calls.join(",")+"]));"],
    {encoding:"utf8",timeout:10000}));
  const observed=calls.map(call=>{
    const [done,ctx]=run("const result="+call+";");
    expect(done).toBe(Undefined);
    return (ctx.value.scope.result as TESString).value;
  });
  expect(observed).toEqual(expected);
});

for(const [label,source] of [
  ["generic receiver, prototype ownership, nonconstruction and replacement",`
    const f=String.prototype.charAt, own=Object.prototype.hasOwnProperty;
    let caught=false;
    try{new f(1);}catch(e){caught=e instanceof TypeError;}
    const first=own.call(String.prototype,"charAt") && f===("abc").charAt &&
      f.name==="charAt" && f.length===1 && f.prototype===undefined && String.prototype.charAt()==="";
    String.prototype.charAt=function(){return "new";};
    module.exports=first && caught && "abc".charAt(0)==="new" && f.call(404,0)==="4" &&
      f.apply(true,[1])==="r" && f.call({},0)==="[";
  `],
  ["arguments then string-hint receiver then numeric position",`
    let trace="";
    const position={valueOf(){trace+="p";return this;},toString(){trace+="n";return this.i;}};
    const parent={toString(){trace+="t";return this;},valueOf(){trace+="v";position.i="2";return "abc";}};
    const receiver=Object.create(parent);
    const n=String.prototype.charAt.call(receiver,(trace+="a",position),(trace+="b",{valueOf(){throw 9;}}));
    module.exports=n==="c" && trace==="abtvpn";
  `],
  ["nullish receivers and abrupt conversions skip later work",`
    let trace="";
    const f=String.prototype.charAt;
    const p={valueOf(){trace+="p";throw 2;}};
    try{f.call(undefined,p);}catch(e){if(e instanceof TypeError)trace+="u";}
    try{f.call(null,p);}catch(e){if(e instanceof TypeError)trace+="n";}
    try{f.call({toString(){throw 1;}},p);}catch(e){trace+=e;}
    try{f.call("",p);}catch(e){trace+=e;}
    try{f.call({toString(){return this;},valueOf(){return this;}},p);}catch(e){if(e instanceof TypeError)trace+="t";}
    module.exports=trace==="un1p2t";
  `],
  ["out-of-range position ignores inherited numeric properties",`
    String.prototype[1]="wrong";
    module.exports="a".charAt(1)==="" && "a"[1]==="wrong";
  `]
])test("String.prototype.charAt "+label,()=>expect(compareModule(source).loaded).toMatchObject({value:true}));

test("finite status code classes retain both outcomes and an unresolved classification",()=>{
  const source=`
    function classify(status){return Number(String(status).charAt(0)+"00");}
    const code=classify(flag?404:503);
    const proof=flag?code===400:code===500;
    const uncertain=code===400;
  `;
  for(const flag of [true,false])expect(compareModule("const flag="+flag+";"+source+"module.exports=proof;").loaded)
    .toMatchObject({value:true});
  const [done,ctx]=run(source,{flag:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  expect(ctx.value.scope.uncertain).toMatchObject({value:undefined});
});

test("conditional conversion effects and UTF-16 position choices stay correlated",()=>{
  const [done,ctx]=run(`
    let trace="";
    const r={toString(){trace+="r";return flag?"abc":"xyz";}};
    const p={valueOf(){trace+="p";return flag?"2":"1";}};
    const result=String.prototype.charAt.call(r,p);
    const proof=trace==="rp" && (flag?result==="c":result==="y");
    const uncertain=result==="c";
  `,{flag:ESBoolean()});
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  expect(ctx.value.scope.uncertain).toMatchObject({value:undefined});
});

test("an open receiver still converts a throwing position and can prove impossible indices",()=>{
  const [done,ctx]=run(`
    let caught;
    try{text.charAt({valueOf(){throw 2;}});}catch(e){caught=e;}
    const proof=caught===2 && text.charAt(-1)==="" && text.charAt(Infinity)==="" && "".charAt(pos)==="";
  `,{text:ESString(),pos:ESNumber()});
  expect(done).toBe(Undefined);
  expect(ctx.value.scope.proof).toMatchObject({value:true});
});

for(const [text,pos,trace] of [
  [ESString(),ESNumber(1),"p"],
  [ESString("abc"),ESNumber(),"p"],
  [ESObject({toString:{}}),ESNumber(1),""],
  [Object.assign(ESObject(),{wellKnownSymbols:new Map([[toPrimitiveSymbol,ESNumber(1)]])}),ESNumber(0),""],
  [{type:"bigint"},ESNumber(0),""],
  [ESString("abc"),{},"p"]
] as [Any,Any,string][])test("unsupported charAt path retains prefix and completed sibling",()=>{
  const [done]=run(`
    let trace="",answer;
    try{answer=String.prototype.charAt.call(flag?text:"ok",{valueOf(){trace+="p";return flag?pos:1;}});}
    catch(e){trace+="caught";}
  `,{text,pos,flag:ESBoolean()});
  if(!isForkedCompletion(done))throw Error("Expected both a boundary and a supported path");
  expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(done.consequent[1].value.scope.trace).toMatchObject({value:trace});
  expect(done.alternate[1].value.scope.answer).toMatchObject({value:"k"});
});

test("known segmented prefixes and late concrete units do not require flattening",()=>{
  const text=ESString([ESString("a"),ESString("bc"),ESString()]);
  const [done,ctx]=run("const first=text.charAt(2);text.charAt(3);",{text});
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(ctx.value.scope.first).toMatchObject({value:"c"});
  const [large,after]=run("const unit=text.charAt(99999);",{text:ESString("a".repeat(99999)+"z")});
  expect(large).toBe(Undefined);
  expect(after.value.scope.unit).toMatchObject({value:"z"});
});

test("recursive receiver conversion stops at a budget and releases its guard",()=>{
  const [done]=run(`
    const f=String.prototype.charAt;
    const r={toString(){return f.call(r,0);}};
    const n=f.call(flag?r:{toString(){return "abc".charAt(1);}},0);
  `,{flag:ESBoolean()});
  if(!isForkedCompletion(done))throw Error("Expected bounded reentry");
  expect(done.consequent[0]).toMatchObject({kind:"budget"});
  expect(done.alternate[1].value.scope.n).toMatchObject({value:"b"});
});
