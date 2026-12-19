import { createHash } from "crypto";
import { execFileSync } from "child_process";
import { readFileSync } from "fs";
import { join } from "path";
import { runFile } from "../src/cli/runtime";
import { assertPinnedNode, withModuleGraphFixture } from "./commonjs/oracle";

test("json-parse-better-errors 1.0.2 preserves data keys across two input texts", () => {
  assertPinnedNode();
  const files: Record<string,string> = {
    "entry.cjs": `
      const parse = require("json-parse-better-errors");
      const first = process.env.FIRST === "yes";
      const text = first
        ? '{"__proto__":{"value":7},"nested":[false,{"value":2}],"dup":1,"dup":3}'
        : '{"__proto__":{"value":8},"nested":[true,{"value":4}],"dup":5}';
      const obj = parse(text);
      module.exports = Object.getPrototypeOf(obj) === Object.prototype &&
        obj.value === undefined && obj.__proto__.value === (first ? 7 : 8) &&
        obj.nested[0] === !first && obj.nested[1].value === (first ? 2 : 4) &&
        obj.dup === (first ? 3 : 5);
    `
  };
  for (const [name, hash] of [
    ["package.json","0cef31721374b7d90ae59b0ced7bd70d57a106edd002b2821741ddcd3ceea6f4"],
    ["index.js","89216d9ffcaf22326ee03bf4ace9e0dda0125e65f1563ad856627d239c8cdd9f"]
  ]) {
    const path = join("node_modules","json-parse-better-errors",name);
    const bytes = readFileSync(path);
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(hash);
    files[path] = bytes.toString("utf8");
  }
  const env={FIRST:{select:{condition:{symbolic:"boolean"},then:"yes",else:"no"}}};
  const config=JSON.stringify({version:1,values:{},process:{env,envComplete:true}});
  withModuleGraphFixture({...files,"env.json":config}, (_,dir) => {
    for (const FIRST of ["yes","no"]) {
      expect(execFileSync(process.env.PROPHET_NODE_BINARY || process.execPath,
        ["--no-global-search-paths","-p",'require("./entry.cjs")'],
        {cwd:dir,env:{FIRST},encoding:"utf8"})).toBe("true\n");
    }
    const environment=join(dir,"env.json");
    const result=runFile({script:"entry.cjs",args:[],runtime:"node@24.21.0",maxSteps:100000,environment},dir);
    expect(result.status).toBe("evaluated");
    expect(result.completion).toMatchObject({type:"boolean",value:true});
    expect([...result.input.sources.keys()].sort()).toEqual(Object.keys(files).map(k=>join(dir,k)).sort());
  });
});
