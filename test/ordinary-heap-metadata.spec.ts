import { evaluateCode, nodeInitialExecutionContext } from "../src";
import { ESBoolean } from "../src/boolean/ESBoolean";
import { encodeGraph } from "../src/cli/graph";
import { createHostFunction, effectContext, effectPaths } from "../src/effects";
import { ExecutionContext, setVariablesInScope } from "../src/execution-context/ExecutionContext";
import { getProperties, getPropertyKeys, ownPropertyPresence, writeProperty } from "../src/execution-context/Heap";
import { ESObject, TESObject } from "../src/Object";
import { matchSymbol } from "../src/Object/wellKnownSymbols";
import { resolveBoolean } from "../src/symbolic";
import { ESNumber, TESBoolean, Undefined } from "../src/types";
import { decodeGraph } from "./decode-cli-graph";

function run(source: string) {
  const observe = createHostFunction("fixture.observe", (_call, context) => [Undefined, context]);
  const [done, current] = evaluateCode(source,
    setVariablesInScope(nodeInitialExecutionContext, { observe, flag: ESBoolean() }));
  expect(done).toBe(Undefined);
  return current;
}

test("ordinary writes retain distinct histories and derive exact metadata after graph transport", () => {
  const current = run(`
    const a={}, b={}, child={}, alias=a;
    a.z=child; b.z=child; observe(a, alias, b);
    a[10]=undefined; a[2]=child; a.z=7; observe(a, alias, b);
    a.last=2; delete a.z; observe(a, alias, b);
    alias.z=child; observe(a, alias, b);
  `);
  const graph = encodeGraph({current});
  const decoded = decodeGraph(JSON.parse(JSON.stringify(graph)));
  for (const state of [current, decoded.current]) {
    const events = effectPaths(state.value.effects)[0].events;
    expect(events).toHaveLength(8);
    const calls = events.filter(e => e.kind === "call");
    expect(new Set(calls.map(e => e.heap)).size).toBe(4);
    const [object, alias, other] = calls[0].call.args as TESObject[];
    expect(object).toBe(alias);
    expect(object).not.toBe(other);
    const child = getProperties(other, effectContext(calls[0], state)).z;
    const expected = [["z"], ["2","10","z"], ["2","10","last"], ["2","10","last","z"]];
    calls.forEach((event, i) => {
      const context = effectContext(event, state);
      expect(event.call).toBe(events[2*i+1].call);
      expect(event.heap).toBe(events[2*i+1].heap);
      expect(event.call.args[0]).toBe(object);
      expect(getPropertyKeys(object, context)).toEqual({kind:"keys", keys:expected[i]});
      expect(ownPropertyPresence(object, "z", context).value).toBe(i !== 2);
      expect(getProperties(other, context).z).toBe(child);
      const properties = getProperties(object, context);
      if (i === 0 || i === 3) expect(properties.z).toBe(child);
      if (i === 1) expect(properties.z).toMatchObject({value:7});
      if (i > 0) {
        expect(properties[2]).toBe(child);
        expect(ownPropertyPresence(object, "10", context).value).toBe(true);
        expect(properties[10]).toMatchObject({type:"undefined"});
      }
      if (i < 2) {
        const entry = event.heap!.get(object)!;
        expect(entry.presence).toBeUndefined();
        expect(entry.keyOrder).toBeUndefined();
      }
    });
  }
});

test("joined order, conditional own undefined, inherited lookup and subsequent assignments stay correlated", () => {
  const current = run(`
    const p={token:42}, a=Object.create(p);
    a.first=1;
    if(flag){a.x=1;a.y=2;a.token=undefined;}else{a.y=2;a.x=1;}
    a.last=4;
    const before=Object.keys(a).join(",");
    const seen=a.hasOwnProperty("token"), read=a.token;
    a.token=8;
    const after=Object.keys(a).join(",");
    const proof=a.token===8 && (flag ?
      seen && read===undefined && before==="first,x,y,token,last" && after===before :
      !seen && read===42 && before==="first,y,x,last" && after==="first,y,x,last,token");
  `);
  expect(resolveBoolean(current.value.scope.proof as TESBoolean, current.value.knowledge)).toBe(true);
});

test("explicit metadata and symbol slots survive an unrelated write", () => {
  const symbolValue = ESNumber(5);
  const target = Object.assign(ESObject(), {wellKnownSymbols:new Map([[matchSymbol, symbolValue]])});
  const present = ESBoolean();
  const old = { properties:{a:ESNumber(1), b:ESNumber(2)}, presence:{a:present},
    keyOrder:{kind:"keys" as "keys", keys:["b","a"]} };
  const initial = ExecutionContext({...nodeInitialExecutionContext.value, heap:new Map([[target,old]])});
  const next = writeProperty(target,"c",ESNumber(3),initial);
  expect(ownPropertyPresence(target,"a",next)).toBe(present);
  expect(getPropertyKeys(target,next)).toEqual({kind:"keys", keys:["b","a","c"]});
  expect(target.wellKnownSymbols.get(matchSymbol)).toBe(symbolValue);
  expect(getPropertyKeys(target,initial)).toBe(old.keyOrder);
});

test("named array writes retain conditional positions for join and pop", () => {
  const current = run(`
    const a=[1]; a.tag=5; if(flag)a.push(2);a.other=3;
    const v=a.pop();const text=a.join(",");
    const proof=a.tag===5 && a.other===3 && (flag?v===2&&text==="1":v===1&&text==="");
  `);
  expect(resolveBoolean(current.value.scope.proof as TESBoolean,current.value.knowledge)).toBe(true);
});

test("a growing table uses implicit presence and order in every operation snapshot", () => {
  const current = run(`
    const table=Object.create(null);
    table.__proto__=7;
    table.constructor=undefined;
    for(let i=0;i<32;i++){
      table["key"+i]=i;
      observe(table);
    }
  `);
  const graph = encodeGraph({current});
  const decoded = decodeGraph(JSON.parse(JSON.stringify(graph)));
  const calls = effectPaths(decoded.current.value.effects)[0].events.filter(e=>e.kind==="call");
  expect(calls).toHaveLength(32);
  const table = calls[0].call.args[0] as TESObject;
  const keys = ["__proto__", "constructor"];
  calls.forEach((event, i) => {
    keys.push("key"+i);
    const context = effectContext(event,decoded.current);
    const entry = event.heap!.get(table)!;
    expect(entry.presence).toBeUndefined();
    expect(entry.keyOrder).toBeUndefined();
    expect(getPropertyKeys(table,context)).toEqual({kind:"keys",keys});
    expect(getProperties(table,context).__proto__).toMatchObject({value:7});
    expect(ownPropertyPresence(table,"constructor",context).value).toBe(true);
    expect(ownPropertyPresence(table,"key"+(i+1),context).value).toBe(false);
  });
});

test("an explicit false override permits reintroduction and descriptor flags still govern writes", () => {
  const target = ESObject();
  const old = {properties:{token:ESNumber(1)}, presence:{token:ESBoolean(false)}};
  const initial = ExecutionContext({...nodeInitialExecutionContext.value,heap:new Map([[target, old]])});
  const after = writeProperty(target, "token", Undefined, initial);
  expect(ownPropertyPresence(target,"token",initial).value).toBe(false);
  expect(ownPropertyPresence(target,"token",after).value).toBe(true);
  expect(getProperties(target,after).token).toBe(Undefined);
  const current = run(`
    const a={};
    Object.defineProperty(a,"hidden",{value:1,configurable:true});
    a.visible=2; a.hidden=3;
    const proof=a.hidden===1 && Object.keys(a).join(",")==="visible";
  `);
  expect(current.value.scope.proof).toMatchObject({value:true});
});
