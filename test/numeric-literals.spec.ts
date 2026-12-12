import { execFileSync } from "child_process";
import { evaluateCode, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { parseECMACompliant } from "../src/parseECMACompliant";
import { Undefined } from "../src/types";
import { assertPinnedNode } from "./commonjs/oracle";

beforeAll(assertPinnedNode);
function native(source: string) {
  return execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
    ["--no-global-search-paths", "-e", source], {encoding: "utf8", timeout: 10000});
}

for (const [name, source] of [
  ["large integer equals its independently converted hexadecimal value", `
    const proof = 1152921504606846976 === parseInt("1000000000000000", 16) &&
      18446744073709551616 === 0x10000000000000000 && 1234567890123456789 === 1234567890123456800;`],
  ["ties round to even and adjacent representable values stay distinct", `
    const proof = 9007199254740993 === 9007199254740992 && 9007199254740995 === 9007199254740996 &&
      1152921504606847104 === 1152921504606846976 && 1152921504606847105 > 1152921504606846976;`],
  ["decimal fractions, exponent, underflow, overflow and negative zero", `
    const proof = 1152921504606846976.0 === 1.152921504606847e18 &&
      .1152921504606846976E+19 === 0x1000000000000000 && 1e309 === Infinity &&
      5e-324 > 0 && 1 / -1e-324 === -Infinity && 1 / -0 === -Infinity;`],
  ["separators within admitted decimal digit sequences", `
    const proof = 1_152_921_504_606_846_976 === 0x1000000000000000 &&
      1_2.3_4e+0_2 === 1234 && .0_5 === 0.05 && 8_0. === 80;`],
  ["static, computed and binding keys use the same rounded number", `
    const a = {1152921504606846976: 7, [1_000]: 5};
    const {1152921504606846976: n, 1000: m} = a;
    const proof = n === 7 && m === 5 && a["1152921504606847000"] === 7 && a[0x1000000000000000] === 7;`],
  ["legacy octal is separate from leading-zero decimal and modern bases", `
    const a = {0777: "yes"};
    const proof = 0777 === 511 && a[511] === "yes" && 008 === 8 && 00128 === 128 &&
      09.5 === 9.5 && 08e2 === 800 && 0o777 === 511 && 0b101 === 5 && 0xFF === 255;`]
]) test(name, () => {
  expect(native(source + ";process.stdout.write(String(proof));")).toBe("true");
  const [done, after] = evaluateCode(source, nodeInitialExecutionContext);
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value: true});
});

test("the rounded value proves each guarded branch without equating distinct neighbors", () => {
  const source = `
    const n = flag ? 1152921504606846976 : 1152921504606847232;
    const proof = flag ? n === 0x1000000000000000 : n > 0x1000000000000000;
    const uncertain = n === 0x1000000000000000;`;
  for (const flag of [true, false]) {
    expect(native("const flag=" + flag + ";" + source + ";process.stdout.write(String(proof && uncertain === flag));")).toBe("true");
  }
  const [done, after] = evaluateCode(source, setVariablesInScope(nodeInitialExecutionContext, {flag: ESBoolean()}));
  expect(done).toBe(Undefined);
  expect(after.value.scope.proof).toMatchObject({value: true});
  expect(after.value.scope.uncertain).toMatchObject({value: undefined});
});

test("invalid separators, strict legacy forms and octal fractions fail before execution", () => {
  for (const literal of ["0_1", "1__2", "1_", "1_.0", "1._0", "077.1", "01e3", '"use strict"; 077', '"use strict"; 08']) {
    expect(native("try {new Function(" + JSON.stringify(literal) + ")} catch(e) {process.stdout.write(e.name)}")).toBe("SyntaxError");
    expect(() => parseECMACompliant(literal)).toThrow(SyntaxError);
  }
});

test("raw spelling and location survive and BigInt never becomes an ordinary number", () => {
  const ast: any = parseECMACompliant("\n(1152921504606846976);");
  const value = ast.body[0].expression;
  expect(value).toMatchObject({raw: "1152921504606846976", value: 0x1000000000000000, loc: {start: {line: 2}}});
  expect(value).not.toHaveProperty("start");
  for (const source of ["1152921504606846976n;", "({1152921504606846976n: 1});"]) {
    expect(evaluateCode(source, nodeInitialExecutionContext)[0]).toMatchObject({type: "ExecutionBoundary", kind: "unsupported"});
  }
});

test("admitted long tokens agree with Node across binary64 precision and range boundaries", () => {
  const tokens = [
    "9007199254740991", "9007199254740992", "9007199254740993", "9007199254740994",
    "1152921504606846975", "1152921504606846976", "1152921504606846977",
    "123456789012345678901234567890", "0000000000001234567890123456789",
    "0xfffffffffffffffffffffff", "0b1" + "01".repeat(32), "0o" + "7654".repeat(8),
    "0" + "1234".repeat(8), "1.7976931348623157e308", "1.7976931348623159e308",
    "2.4703282292062327e-324", "2.4703282292062328e-324", "9".repeat(400) + "e-399"
  ];
  const source = "const values = [" + tokens.join(",") + "];";
  const expected = JSON.parse(native(source + "process.stdout.write(JSON.stringify(values.map(String)));"));
  const ast: any = parseECMACompliant(source);
  const elements = ast.body[0].declarations[0].init.elements;
  expect(elements.map((node: any) => node.raw)).toEqual(tokens);
  expect(elements.map((node: any) => String(node.value))).toEqual(expected);
});

test("a legacy octal followed by member access cannot be consumed as one decimal literal",()=>{
  for(const token of ["077._1","077.e1","077.e+1","077.E-1"]) {
    const expected=token.includes("+") || token.includes("-") ? "NaN" : "undefined";
    expect(native("process.stdout.write(String("+token+"));")).toBe(expected);
    expect(()=>parseECMACompliant(token)).toThrow(/ambiguous legacy octal member/);
  }
});
