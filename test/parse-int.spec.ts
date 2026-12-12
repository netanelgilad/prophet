import { execFileSync } from "child_process";
import { evaluateCode, nodeInitialExecutionContext, hasExecutionBoundary, isForkedCompletion, isThrownValue } from "../src";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { ESObject } from "../src/Object";
import { toPrimitiveSymbol } from "../src/Object/wellKnownSymbols";
import { ESString } from "../src/string/String";
import { Any, ESNumber } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";

beforeAll(assertPinnedNode);

const nodeBinary = process.env.PROPHET_NODE_BINARY || process.execPath;

function run(source: string, input: { [key: string]: Any } = {}) {
  return evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, input));
}

function scope(source: string, input: { [key: string]: Any } = {}) {
  const [completion, context] = run(source, input);
  expect(hasExecutionBoundary(completion)).toBe(false);
  expect(isForkedCompletion(completion)).toBe(false);
  expect(isThrownValue(completion)).toBe(false);
  expect(context.value.uncaught).toBeUndefined();
  return context.value.scope;
}

// The native oracle checks the concrete expectation independently under pinned
// Node 24.21.0. Every compare source must define `proof` as true natively.
function compare(source: string) {
  assertPinnedNode();
  const native = execFileSync(nodeBinary,
    ["-e", source + ";process.stdout.write(JSON.stringify(proof));"],
    { encoding: "utf8", timeout: 10000, env: { ...process.env, NODE_OPTIONS: "", NODE_PATH: "" } });
  expect(JSON.parse(native)).toBe(true);
  const result = scope(source);
  expect(result.proof).toMatchObject({ value: true });
  return result;
}

describe("parseInt", () => {
  test("parses decimal with whitespace, sign and trailing garbage", () => {
    compare(`const proof = parseInt("42") === 42 && parseInt("  42  ") === 42
      && parseInt("-42") === -42 && parseInt("+42") === 42 && parseInt("42abc") === 42;`);
  });

  test("no parseable digits yields NaN", () => {
    compare(`const a = parseInt("abc"), b = parseInt(""), c = parseInt("-");
      const proof = a !== a && b !== b && c !== c && typeof a === "number";`);
  });

  test("auto radix strips a 0x prefix after an optional sign", () => {
    compare(`const proof = parseInt("0x1A") === 26 && parseInt("-0x10") === -16
      && parseInt("0b11") === 0 && parseInt("08") === 8;`);
  });

  test("explicit radix parses digits and allows the 0x prefix only for 16", () => {
    compare(`const proof = parseInt("1A", 16) === 26 && parseInt("0x1A", 16) === 26
      && parseInt("10", 2) === 2 && parseInt("z", 36) === 35
      && parseInt("  -0X1f  ", 16) === -31;`);
  });

  test("out-of-range radices yield NaN and fractional radices truncate", () => {
    compare(`const a = parseInt("10", 37), b = parseInt("10", 1);
      const proof = a !== a && b !== b && parseInt("10", 10.9) === 10;`);
  });

  test("an omitted radix argument behaves as auto", () => {
    compare(`const proof = parseInt("10", undefined) === 10 && parseInt("0x10", undefined) === 16;`);
  });

  test("large integers round to the nearest double", () => {
    compare(`const proof = parseInt("9007199254740993") === 9007199254740992;`);
  });

  test("the global carries pinned length and name metadata", () => {
    compare(`const proof = parseInt.length === 2 && parseInt.name === "parseInt";`);
  });

  test("converts missing and primitive inputs before collecting digits", () => {
    compare(`const a=parseInt(), b=parseInt(undefined,10), c=parseInt(null), d=parseInt(true);
      const proof=a!==a && b!==b && c!==c && d!==d && parseInt(-42.7)===-42 &&
        parseInt(1e21)===1 && parseInt(undefined,36)===86464843759093 &&
        parseInt(true,36)===1389110 && parseInt(null,36)===1112745;`);
  });

  test("applies ToInt32 to primitive radices including numeric strings", () => {
    compare(`const a=parseInt("10",true);
      const proof=a!==a && parseInt(10," 2.9 ")===2 && parseInt("0x10",false)===16 &&
        parseInt("10","4294967299")===3 && parseInt("10",null)===10 &&
        parseInt("0xF","not a number")===15 && parseInt("12","0x10")===18;`);
  });

  test("observes string hint then number hint, each with fallback and receiver", () => {
    compare(`let order="";
      const radix={valueOf(){order+="v";return this;},toString(){order+="t";return this.base;}};
      const text={toString(){order+="s";return this;},valueOf(){order+="n";radix.base="16";return "1b";}};
      const proof=parseInt(text,radix)===27 && order==="snvt";`);
  });

  test("a throwing conversion suppresses later work and preserves prior changes", () => {
    compare(`let order="";
      const input={toString(){order+="s";throw "X";}};
      const radix={valueOf(){order+="v";throw "Y";}};
      try{parseInt(input,radix);}catch(e){order+=e;}
      try{parseInt({toString(){order+="a";return "bad";}},radix);}catch(e){order+=e;}
      const broken={toString(){return this;},valueOf(){return this;}};
      try{parseInt(broken,radix);}catch(e){if(e instanceof TypeError)order+="T";}
      try{parseInt(1,broken);}catch(e){if(e instanceof TypeError)order+="T";}
      const proof=order==="sXavYTT";`);
  });

  test("symbolic text and radix stay correlated through conversion", () => {
    const result=scope(`let trace="";
      const value=parseInt({toString(){trace+="s";return flag?10:"11";}},
        {valueOf(){trace+="v";return flag?"2":3;}});
      const proof=trace==="sv" && (flag?value===2:value===4);
      const uncertain=value===2;`,{flag:ESBoolean()});
    expect(result.proof).toMatchObject({value:true});
    expect(result.uncertain).toMatchObject({value:undefined});
  });

  test("a conditional throw skips radix only on that path", () => {
    const result=scope(`let trace="",value=0;
      try{value=parseInt({toString(){trace+="s";if(flag)throw "x";return "10";}},
        {valueOf(){trace+="v";return 2;}});}catch(e){trace+=e;}
      const proof=flag?trace==="sx"&&value===0:trace==="sv"&&value===2;`,{flag:ESBoolean()});
    expect(result.proof).toMatchObject({value:true});
  });

  test("an open digit sequence keeps a completing sibling and prior radix effects", () => {
    const [done]=run(`let trace="";
      const value=parseInt(flag?open:"11",{valueOf(){trace+="v";return 2;}});`,
      {flag:ESBoolean(),open:ESString()});
    if(!isForkedCompletion(done))throw Error("missing fork");
    expect(done.consequent[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
    expect(done.consequent[1].value.scope.trace).toMatchObject({value:"v"});
    expect(done.alternate[1].value.scope.value).toMatchObject({value:3});
  });

  test("open radix, exotic objects and unclassified protocols remain explicit", () => {
    const hook=Object.assign(ESObject(),{wellKnownSymbols:new Map([[toPrimitiveSymbol,ESNumber(1)]])});
    for(const item of [hook,ESNumber(),ESString(),{type:"unclassified"}]){
      for(const source of ['parseInt(item);','parseInt("10",item);']){
        expect(run(source,{item})[0]).toMatchObject({type:"ExecutionBoundary",kind:"unsupported"});
      }
    }
  });

  test("the digit budget applies after both conversions", () => {
    const [done,after]=run(`let order="";
      parseInt({toString(){order+="s";return text;}},{valueOf(){order+="v";return 2;}});`,
      {text:ESString("1".repeat(65537))});
    expect(done).toMatchObject({type:"ExecutionBoundary",kind:"budget"});
    expect(after.value.scope.order).toMatchObject({value:"sv"});
  });

  test("symbolic booleans split through both primitive conversions", () => {
    const result=scope(`const text=parseInt(flag,36), radix=parseInt("10",flag);
      const proof=flag?text===1389110&&radix!==radix:text===25689038&&radix===10;
      const uncertain=radix===10;`,{flag:ESBoolean()});
    expect(result.proof).toMatchObject({value:true});
    expect(result.uncertain).toMatchObject({value:undefined});
  });

  test("an open text still evaluates and propagates a throwing radix", () => {
    const result=scope(`let trace="";
      try{parseInt(open,{valueOf(){trace+="v";throw "x";}});}catch(e){trace+=e;}
      const proof=trace==="vx";`,{open:ESString()});
    expect(result.proof).toMatchObject({value:true});
  });
});
