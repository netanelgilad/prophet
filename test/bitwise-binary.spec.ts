import { execFileSync } from "child_process";
import { evaluateCode, isForkedCompletion, nodeInitialExecutionContext } from "../src";
import { symbolicNumberArray } from "../src/array/symbolic";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESObject } from "../src/Object";
import { toPrimitiveSymbol } from "../src/Object/wellKnownSymbols";
import { ESString } from "../src/string/String";
import { Any, ESNumber, Undefined } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
function run(source: string, inputs: Record<string, Any> = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, inputs));
}

function prove(source: string, inputs: Record<string, Any> = {}) {
  const [done, after] = run(source, inputs);
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({ value: true });
  return after.value.scope;
}

for (const [name, source] of [
  ["signed wrap, truncation and masked counts", `
    const proof=(1<<31)===-2147483648 && (-1<<32)===-1 && (5<<-1)===-2147483648 &&
      (0xffffffff|0)===-1 && (4294967298.25<<33.9)===4 && (-3.75|4)===-3 &&
      1/(-0|0)===Infinity && 1/(NaN<<Infinity)===Infinity && (Infinity|2)===2;`],
  ["primitive number coercion and precedence", `
    const proof=(" 0x10 "<<true)===32 && ("bad"|null)===0 && (undefined|false)===0 &&
      ("3"|4)===7 && (2+3<<2|3)===23 && (0|1<2)===1;`],
  ["both expression effects precede the two conversions", `
    let trace="";
    const right={valueOf(){trace+="bad";return 7;}};
    const left={valueOf(){trace+="l";right.valueOf=function(){trace+="r";return "2";};return {};},
      toString(){trace+="s";return 3;}};
    const result=((trace+="L",left)<<(trace+="R",right));
    const proof=trace==="LRlsr" && result===12;`],
  ["throwing expressions and conversions suppress later work", `
    let trace="";
    function fail(){trace+="x";throw 2;}
    const left={valueOf(){trace+="l";throw 3;}},right={valueOf(){trace+="r";return 8;}};
    try{left|fail();}catch(e){trace+=e;}
    try{left<<right;}catch(e){trace+=e;}
    try{({toString(){return {};}})|right;}catch(e){if(e instanceof TypeError)trace+="t";}
    const proof=trace==="x2l3t";`],
  ["compound assignment saves the reference, read value and right operand", `
    let a=[3], n=0, count=0;const old=a;
    function base(){count++;return a;}
    const result=(base()[n++]<<=(a=[2],old[0]=8,1));
    let b=2;const value=(b|=(b=8,1));
    const proof=n===1 && count===1 && a[0]===2 && old[0]===6 && result===6 && b===3 && value===3;`],
  ["failed write and nullish base preserve the proper effect prefix", `
    let trace="";const x=1;
    try{x<<={valueOf(){trace+="v";return 2;}};}catch(e){if(e instanceof TypeError)trace+="t";}
    try{null[(trace+="k",{toString(){trace+="s";return "x";}})]|=(trace+="r",1);}
    catch(e){if(e instanceof TypeError)trace+="n";}
    const proof=x===1 && trace==="vtkn";`],
  ["conversion failure skips the write", `
    let trace="";const o={x:3};const key={toString(){trace+="k";return "x";}};
    try{o[key]<<={valueOf(){trace+="v";throw 1;}};}catch(e){trace+=e;}
    const proof=o.x===3 && trace==="kv1";`]
]) test("bitwise " + name, () => {
  const result = execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["--no-global-search-paths", "-e", source + ";process.stdout.write(String(proof))"],
    { encoding: "utf8", timeout: 10000 });
  expect(result).toBe("true");
  prove(source);
});

test("finite symbolic alternatives retain conversion state and selected member writes", () => {
  const scope = prove(`
    const a={x:2}, b={y:3}; let calls=0;
    const old=flag?a:b, key=flag?"x":"y";
    const result=(old[key]<<={valueOf(){calls++;return flag?1:2;}});
    const v=flag|2;
    const proof=calls===1 && (flag?result===4 && a.x===4 && b.y===3 && v===3:
      result===12 && b.y===12 && a.x===2 && v===2);
    const uncertain=result===4;
  `, { flag: ESBoolean() });
  expect(scope.uncertain).toMatchObject({ value: undefined });
});

test("open numbers and numeric strings keep signed bounds without guessing individual bits", () => {
  const scope = prove(`
    const x=open<<count, y=text|0;
    const proof=x>=-2147483648 && x<=2147483647 && y>=-2147483648 && y<=2147483647 &&
      (open|-1)===-1 && (-1|text)===-1 && (0<<count)===0;
    const unknown=x===0, other=y===5;
  `, { open: ESNumber(), count: ESNumber(), text: ESString() });
  expect(scope.x).toMatchObject({ expression: { kind: "binary", operator: "<<" } });
  expect(scope.y).toMatchObject({ expression: { kind: "binary", operator: "|" } });
  for (const key of ["unknown", "other"]) expect(scope[key]).toMatchObject({ value: undefined });
});

test("a known mask does not skip an observable conversion or swallow an unsupported branch", () => {
  const exotic = Object.assign(ESObject(), { wellKnownSymbols: new Map([[toPrimitiveSymbol, ESNumber(3)]]) });
  const [done] = run(`
    let n=0; const a={x:-1};
    const value=(a.x|=(n=1,flag?exotic:{valueOf(){n++;return 2;}}));
    const proof=value===-1 && a.x===-1 && n===2;
  `, { flag: ESBoolean(), exotic });
  if (!isForkedCompletion(done)) throw Error("expected conditional boundary");
  expect(done.consequent[0]).toMatchObject({ type: "ExecutionBoundary", kind: "unsupported" });
  expect(done.consequent[1].value.scope.n).toMatchObject({ value: 1 });
  expect(done.alternate[1].value.scope.proof).toMatchObject({ value: true });
});

test("a symbolic dense index is captured before the right operand changes the binding", () => {
  const i=ESNumber();
  i.knowledge=[{kind:"integer",subject:i},{kind:"order",left:ESNumber(0),right:i,strict:false},
    {kind:"order",left:i,right:ESNumber(3),strict:false}];
  const a=symbolicNumberArray({minimumLength:0,maximumLength:4,element:ESNumber(1)});
  prove(`let proof=true;if(i<a.length){a[i]=2;const saved=i;const v=(a[i]|=(i=0,4));proof=v===6&&a[saved]===6;}`,{i,a});
});

test("unsupported numeric domains and open property names are explicit analysis stops", () => {
  for (const source of ["1n<<0n;", "1|2n;", "x<<1;", "1|[];", "({a:1})[key]|=1;"]) {
    const [done]=run(source,{x:{type:"unclassified"},key:ESString()});
    expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  }
});

// ECMA-262 §6.2.5 GetValue stores the converted key on the reference.
// Pinned Node instead converts again in PutValue. Record both outcomes
// explicitly, including which property receives the result.
for (const [operator, value] of [["|=", 5], ["<<=", 16], [">>=", 0], ["&=", 0], ["+=", 5]]) {
  test(operator + " captures the key once despite the pinned Node difference", () => {
    const source = `
      let trace=""; const o={a:1,b:2};
      const key={toString(){trace+="k";return trace==="ek"?"a":"b";}};
      const result=(o[(trace+="e",key)]${operator}(trace+="r",4));
    `;
    const output = execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
      ["--no-global-search-paths", "-e", source + "process.stdout.write(JSON.stringify([trace,result,o.a,o.b]));"],
      { encoding: "utf8", timeout: 10000 });
    expect(JSON.parse(output)).toEqual(["ekrk", value, 1, value]);
    prove(source + `const proof=trace==="ekr" && result===${value} && o.a===${value} && o.b===2;`);
  });
}

test("conditional key coercions capture the selected property before right operand changes", () => {
  prove(`
    let first=flag; const key={toString(){return first?"x":"y";}};
    const o={x:1,y:2}; const result=(o[key]|=(first=!first,4));
    const proof=flag?o.x===5 && o.y===2 && result===5:o.x===1 && o.y===6 && result===6;
  `,{flag:ESBoolean()});
});

test("a throwing conversion on one path skips the right conversion and compound write", () => {
  const scope = prove(`
    let trace="", caught=false;
    const prior={valueOf(){trace+="l"; if(flag) throw 3; return 2;}};
    const o={x:prior};const rhs={valueOf(){trace+="r";return 1;}};
    try{o.x<<=rhs;}catch(e){caught=e===3;}
    const proof=flag?caught && trace==="l" && o.x===prior:!caught && trace==="lr" && o.x===4;
  `,{flag:ESBoolean()});
  expect(scope.caught).toMatchObject({value:undefined});
});

test("late unsupported conversion keeps effects and cannot be caught as a guest failure", () => {
  const [done,after]=run(`
    let trace="", x=3;
    try{x|=(trace+="e",{valueOf(){trace+="v";return opaque;}});}
    catch(e){trace+="caught";}
  `,{opaque:{type:"bigint"}});
  expect(done).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
  expect(after.value.scope.trace).toMatchObject({value:"ev"});
  expect(after.value.scope.x).toMatchObject({value:3});
});

test("signed shifts and intersections match Node for wrapped operands and masked counts", () => {
  const values = ["-Infinity", "-4294967297.75", "-2147483648", "-33", "-1.9", "-0", "0", "1.9",
    "31", "32", "33", "2147483647", "4294967295", "4294967298.25", "Infinity", "NaN",
    "null", "true", "undefined", "' 0x3f '", "'bad'"];
  const pairs: string[] = [];
  for (const left of values) for (const right of values) {
    pairs.push(left + " >> " + right, left + " & " + right);
  }
  const native: number[] = JSON.parse(execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["--no-global-search-paths", "-e", "process.stdout.write(JSON.stringify([" + pairs.join(",") + "]));"],
    { encoding: "utf8", timeout: 10000 }));
  for (let i = 0; i < pairs.length; i++) {
    const [done, ctx] = run("const n = " + pairs[i] + ";");
    expect(done).toBe(Undefined);
    expect((ctx.value.scope.n as {value:number}).value).toBe(native[i]);
  }
});

for (const op of [">>", "&", "<<", "|"]) {
  test(op + " converts in order and throws guest TypeError for direct and returned symbols", () => {
    const source = `
      let trace="", caught=0;
      const a={valueOf(){trace+="a";return 0;}}, b={valueOf(){trace+="b";return Symbol();}};
      try{(trace+="L",a) ${op} (trace+="R",b);}catch(e){if(e instanceof TypeError)caught++;}
      try{b ${op} a;}catch(e){if(e instanceof TypeError)caught++;}
      try{a ${op} Symbol();}catch(e){if(e instanceof TypeError)caught++;}
      try{Symbol() ${op} a;}catch(e){if(e instanceof TypeError)caught++;}
      const proof=trace==="LRabba" && caught===4;
    `;
    const expected = execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
      ["--no-global-search-paths", "-e", source + ";process.stdout.write(String(proof));"],
      { encoding:"utf8", timeout:10000 });
    expect(expected).toBe("true");
    prove(source);
  });
}

test("signed shifts and masks keep finite choices correlated through compound writes", () => {
  const scope = prove(`
    const a={x:-129}, b={y:192}, target=flag?a:b;
    let n=0;
    const high=(target[flag?"x":"y"]>>={valueOf(){n++;return flag?6:7;}});
    const low=(target[flag?"x":"y"]&=63);
    const proof=n===1 && (flag?high===-3 && low===61 && a.x===61 && b.y===192:
      high===1 && low===1 && a.x===-129 && b.y===1);
    const uncertain=low===1;
  `, {flag:ESBoolean()});
  expect(scope.uncertain).toMatchObject({value:undefined});
});

test("open Number results retain signed and mask bounds without inventing low bits", () => {
  const scope = prove(`
    const sign=x>>31, byte=text&255, high=0x80000000&x, y=-8>>count, z=x>>count;
    const proof=sign>=-1 && sign<=0 && byte>=0 && byte<=255 && high>=-2147483648 && high<=0 &&
      y>=-8 && y<=-1 && z>=-2147483648 && z<=2147483647 &&
      (-1>>count)===-1 && (4294967296>>count)===0 && (x&0)===0 && (NaN&x)===0;
    const unknownSign=sign===0, unknownByte=byte===255, unknownHigh=high===0, unknownShift=z===0;
  `, {x:ESNumber(), count:ESNumber(), text:ESString()});
  for (const name of ["unknownSign","unknownByte","unknownHigh","unknownShift"]) {
    expect(scope[name]).toMatchObject({value:undefined});
  }
  expect(scope.sign).toMatchObject({expression:{kind:"binary",operator:">>"}});
  expect(scope.byte).toMatchObject({expression:{kind:"binary",operator:"&"}});
});

for (const op of [">>", "&"]) {
  test(op + " retains unsupported conversion effects and skips the compound write", () => {
    const [done] = run(`
      let n=0, value=0;
      try{value ${op}= {valueOf(){n++;return flag?opaque:3;}};}catch(e){n=10;}
      const proof=value===0 && n===1;
    `, {flag:ESBoolean(), opaque:{type:"bigint"}});
    if (!isForkedCompletion(done)) throw Error("Expected a guarded conversion");
    expect(done.consequent[0]).toMatchObject({kind:"unsupported"});
    expect(done.consequent[1].value.scope.n).toMatchObject({value:1});
    expect(done.consequent[1].value.scope.value).toMatchObject({value:0});
    expect(done.alternate[1].value.scope.proof).toMatchObject({value:true});
  });

  test(op + " preserves the abrupt branch and leaves unsupported primitives explicit", () => {
    prove(`
      let calls=0,caught=false; const prior={valueOf(){calls++; if(flag)throw 1; return 8;}};
      let v=prior;
      try{v ${op}= {valueOf(){calls++;return 2;}};}catch(e){caught=e===1;}
      const proof=flag?caught && calls===1 && v===prior:!caught && calls===2 && v===${op===">>"?2:0};
    `, {flag:ESBoolean()});
    for (const code of ["1n "+op+" 2n", "1 "+op+" []", "x "+op+" 0", "1 "+op+" fake"]) {
      expect(run(code, {x:{},fake:{type:"symbol"}})[0]).toMatchObject({kind:"unsupported"});
    }
  });
}

test("conditional symbol failure takes precedence over an unsupported right conversion", () => {
  const [done] = run(`
    let n=0,caught=false;
    const left=flag?Symbol("no"):8;
    try { left >> (n++, opaque); } catch(e) { caught=e instanceof TypeError; }
    const proof=caught && n===1;
  `, {flag:ESBoolean(), opaque:{}});
  if (!isForkedCompletion(done)) throw Error("Expected divergent conversion paths");
  expect(done.consequent[1].value.scope.proof).toMatchObject({value:true});
  expect(done.alternate[0]).toMatchObject({kind:"unsupported"});
  expect(done.alternate[1].value.scope.n).toMatchObject({value:1});
  expect(done.alternate[1].value.scope.caught).toMatchObject({value:false});
});

test("sign extraction and masking distinguish all independent input choices", () => {
  const scope = prove(`
    const x=negative?-65:128, y=wide?7:6;
    const result=(x>>y)&63;
    const proof=negative ? (wide?result===63:result===62) : (wide?result===1:result===2);
    const uncertain=result===63;
  `, {negative:ESBoolean(),wide:ESBoolean()});
  expect(scope.uncertain).toMatchObject({value:undefined});
});
