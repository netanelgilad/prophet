import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { getProperties, writeFunctionPrototype } from "../src/execution-context/Heap";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { sloppyBoxPrototypes } from "../src/Function/boxing";
import { ESObject } from "../src/Object";
import { matchSymbol } from "../src/Object/wellKnownSymbols";
import { createRegExpLiteral, getRegExpPrototype } from "../src/regexp/RegExp";
import { ESString } from "../src/string/String";
import { resolveBoolean } from "../src/symbolic";
import { ESNumber, TESBoolean, Undefined } from "../src/types";
import { assertPinnedNode, compareModule } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
for (const source of [
  'const m=String.prototype.match;const r=m.call("function $read() {}",/^function\\s*([\\w$]+)/);module.exports=m.length===1&&m.name==="match"&&r[1]==="$read"&&r.index===0;',
  'const r="ba".match(/(a)(b)?/);module.exports=r[0]==="a"&&r.length===3&&r[2]===undefined&&r.index===1&&r.input==="ba"&&"groups" in r;',
  'const re=/a/;let hits=0;const i={valueOf(){hits++;return 7;}};re.lastIndex=i;module.exports="a".match(re)[0]==="a"&&hits===1&&re.lastIndex===i;',
  'const re=/a/y;re.lastIndex=1;module.exports="ba".match(re).index===1&&re.lastIndex===2&&"ba".match(re)===null&&re.lastIndex===0;',
  'const re=/(a)/ig;re.lastIndex={valueOf(){throw 1;}};const r="Abba".match(re);module.exports=r.join()==="A,a"&&!("index" in r)&&re.lastIndex===0;',
  'const re=/a/gy;module.exports="aaba".match(re).length===2&&re.lastIndex===0&&"ba".match(re)===null;',
  'module.exports="😀".match(/(?:)/g).length===3&&"".match(/(?:)/g).length===1;',
  'module.exports="abc".match()[0]===""&&"xxnull".match(null).index===2&&String.prototype.match.call(123,"2")[0]==="2";',
  'let order="";const x={toString(){order+="s";return "abc";}},y={toString(){order+="p";return "b";}};module.exports=String.prototype.match.call(x,y).index===1&&order==="sp";',
  'let n=0;try{"abc".match("[");}catch(e){if(e instanceof SyntaxError)n++;}try{String.prototype.match.call(null,/a/);}catch(e){if(e instanceof TypeError)n++;}module.exports=n===2;'
]) test("pinned match: " + source.slice(0,55), () => {
  expect(compareModule(source).loaded).toMatchObject({ value:true });
});

const run = (source:string) => evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, {
  flag: ESBoolean(), open: ESString(), opaque: {}
}));

test("symbolic text and lastIndex retain the same choice and unresolved result",()=>{
  const [done, after]=run('const r=/a/y;r.lastIndex=flag?1:0;const hit=(flag?"ba":"b").match(r)!==null;const proof=flag?hit&&r.lastIndex===2:!hit&&r.lastIndex===0;');
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value:true});
  expect(resolveBoolean(after.value.scope.hit as TESBoolean)).toBeUndefined();
});

for(const operation of ['open.match(r)', '"a".match(open)', '"a".match(opaque)', '"a".match(/a/u)', '"aa".match(/(a)\\2/)', '"a".match(/a{150}/)']) {
  test("match guard retains sibling for "+operation,()=>{
    const [done]=run('const r=/a/g;r.lastIndex=9;if(flag){'+operation+';}const proof=r.lastIndex===9;');
    if(!isForkedCompletion(done))throw Error("Expected guarded match");
    expect(done.consequent[0]).toMatchObject({kind:operation.includes("150")?"budget":"unsupported"});
    expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
  });
}

test("an explicit non-callable match hook rejects before receiver conversion",()=>{
  const search=ESObject();
  search.wellKnownSymbols=new Map([[matchSymbol,ESBoolean(false)]]);
  const [done, after]=evaluateCode('let hit=0;try{String.prototype.match.call({toString(){hit=9;}},search);}catch(e){if(e instanceof TypeError)hit++;}',setVariablesInScope(nodeInitialExecutionContext,{search}));
  expect(done).toBe(Undefined);
  expect(after.value.scope.hit).toMatchObject({value:1});
});

test("overridden exec never falls back to the intrinsic",()=>{
  const search=createRegExpLiteral("a","");
  search.properties.exec=ESBoolean(false);
  const [done]=evaluateCode('"a".match(search);',setVariablesInScope(nodeInitialExecutionContext,{search}));
  expect(done).toMatchObject({kind:"unsupported"});
});

test("recursive conversion stops with a budget and releases later calls",()=>{
  const [done]=run('const x={toString(){return String.prototype.match.call(x,"a");}};if(flag)String.prototype.match.call(x,"a");const proof="a".match("a")[0]==="a";');
  if(!isForkedCompletion(done))throw Error("Expected guarded recursion");
  expect(done.consequent[0]).toMatchObject({kind:"budget"});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("escaped spaces denote literal spaces, including inside a legacy class",()=>{
  expect(compareModule(String.raw`
    const text="x y z";
    module.exports=text.match(/\ /g).length===2&&text.match(/[\ ]/).index===1&&
      /\ /.test(" ")&&!/\ /.test("\t")&&"a- b".match(/[-\ ]+/)[0]==="- ";
  `).loaded).toMatchObject({value:true});
});

test("global match resets the index before the matcher stops on an open input",()=>{
  const re=createRegExpLiteral("x","g");
  const [done]=evaluateCode('r.lastIndex=8;if(flag)open.match(r);const proof=r.lastIndex===8;',
    setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),open:ESString(),r:re}));
  if(!isForkedCompletion(done))throw Error("Expected guarded match");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(getProperties(re,done.consequent[1]).lastIndex).toMatchObject({value:0});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("a custom match method receives the raw receiver before coercion",()=>{
  const search=ESObject();
  const [,setup]=evaluateCode('function hook(x){return this===search&&x===receiver;}',nodeInitialExecutionContext);
  search.wellKnownSymbols=new Map([[matchSymbol,setup.value.scope.hook]]);
  const [done,after]=evaluateCode('const receiver={toString(){throw 1;}};const proof=String.prototype.match.call(receiver,search);',
    setVariablesInScope(setup,{search}));
  expect(done===Undefined).toBe(true);
  expect(after.value.scope.proof).toMatchObject({value:true});
});

test("borrowed intrinsic matcher rejects a primitive before converting its input",()=>{
  const hook=getRegExpPrototype().wellKnownSymbols!.get(matchSymbol);
  if(!hook)throw Error("Expected a match hook");
  const [done,after]=evaluateCode('let hit=0;try{hook.call(1,{toString(){hit=2;}});}catch(e){if(e instanceof TypeError)hit++;}',
    setVariablesInScope(nodeInitialExecutionContext,{hook}));
  expect(done===Undefined).toBe(true);
  expect(after.value.scope.hit).toMatchObject({value:1});
});

for(const key of ["name","length"])test("inheritance from a partial builtin guards "+key,()=>{
  const source=`
    function F(){} F.prototype=String.prototype.match;
    const x=new F(); x.${key}=42; module.exports=x.${key}===42;
  `;
  const [done]=evaluateCode(source,nodeInitialExecutionContext);
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
});

for(const flags of ["g","gy","y"])test("guard lastIndex after string conversion for "+flags,()=>{
  const re=createRegExpLiteral("a",flags);
  Object.assign(re,{unmodeledPropertyWrites:["lastIndex"]});
  const [done]=evaluateCode(`
    let seen=0;
    const input={toString(){seen++;return "a";}};
    if(flag)String.prototype.match.call(input,re);
    const proof=seen===0;
  `,setVariablesInScope(nodeInitialExecutionContext,{re,flag:ESBoolean()}));
  if(!isForkedCompletion(done))throw Error("Expected a lastIndex guard");
  expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(done.consequent[1].value.scope.seen).toMatchObject({value:1});
  expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
});

test("numeric patterns use primitive text after looking up the match protocol",()=>{
  expect(compareModule(`
    const p=Object.getPrototypeOf(3), r="1234567890".match(3);
    const tag="0".match(-0), decimal="1x5".match(1.5);
    module.exports=p===Number.prototype && Object.getPrototypeOf(p)===Object.prototype &&
      r[0]==="3" && r.index===2 && r.input==="1234567890" && r.length===1 &&
      tag[0]==="0" && decimal[0]==="1x5" && "abc".match(7)===null;
  `).loaded).toMatchObject({value:true});
});

test("a finite numeric pattern retains hit and miss, while an open pattern stops after receiver coercion",()=>{
  const [done,ctx]=run(`
    const hit="abc3".match(flag?3:7)!==null;
    const proof=flag?hit:!hit;
  `);
  if(done!==Undefined)throw Error("Expected numeric pattern completion");
  expect(ctx.value.scope.proof).toMatchObject({value:true});
  expect(resolveBoolean(ctx.value.scope.hit as TESBoolean)).toBeUndefined();
  const [fork]=evaluateCode(`
    let n=0;
    const r=String.prototype.match.call({toString(){n++;return "abc3";}}, flag?open:3);
    const ok=r.index===3 && n===1;
  `,setVariablesInScope(nodeInitialExecutionContext,{flag:ESBoolean(),open:ESNumber()}));
  if(!isForkedCompletion(fork))throw Error("Expected a guarded numeric pattern");
  expect(fork.consequent[0]).toMatchObject({kind:"unsupported"});
  expect(fork.consequent[1].value.scope.n).toMatchObject({value:1});
  expect(fork.alternate[1].value.scope.ok).toMatchObject({value:true});
});

test("numeric pattern lookup respects inherited match hooks before converting the receiver",()=>{
  const parent=ESObject();
  parent.wellKnownSymbols=new Map([[matchSymbol,ESBoolean(false)]]);
  const context=writeFunctionPrototype(sloppyBoxPrototypes.number!,parent,nodeInitialExecutionContext);
  const [done,after]=evaluateCode(`
    let converted=false,caught=false;
    try{String.prototype.match.call({toString(){converted=true;return "3";}},3);}
    catch(e){caught=e instanceof TypeError;}
    const proof=caught && !converted;
  `,context);
  if(done!==Undefined)throw Error("Expected numeric pattern completion");
  expect(after.value.scope.proof).toMatchObject({value:true});
});
