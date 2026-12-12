import {execFileSync} from "child_process";
import {evaluateCode,nodeInitialExecutionContext} from "../src";
import {Undefined} from "../src/types";
import {assertPinnedNode} from "./commonjs/oracle";

for (const key of ["method", "['method']", "[(keyCalls++, 'method')]"]) {
  test("concise method preserves the receiver but cannot construct " + key, () => {
    assertPinnedNode();
    const source = `
      let keyCalls = 0, calls = 0;
      const o = { ${key}(arg) { calls++; return this.value + arg; }, value: 4, fn:function(){} };
      const fn = o.method;
      const initial = fn.prototype === undefined;
      const direct = o.method(2);
      const borrowed = fn.call({value:10},1);
      fn.prototype = {};
      let caught = false;
      try { new fn(3); } catch(e) { caught = e instanceof TypeError; }
      const proof = initial && direct === 6 && borrowed === 11 && calls === 2 &&
        caught && keyCalls === ${key.includes("++") ? 1 : 0} && typeof o.fn.prototype === "object";
    `;
    const native = execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
      ["--no-global-search-paths","-e",source+"process.stdout.write(JSON.stringify(proof));"],
      {encoding:"utf8",env:{},timeout:10000});
    expect(native).toBe("true");
    const [done,context] = evaluateCode(source,nodeInitialExecutionContext);
    expect(done).toBe(Undefined);
    expect(context.value.scope.proof).toMatchObject({value:true});
  });
}
