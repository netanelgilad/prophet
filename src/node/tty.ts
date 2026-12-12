import { ESBoolean } from "../boolean/ESBoolean";
import { withValue } from "../conversion/toString";
import { createHostFunction } from "../effects";
import { captureExecutionBoundary, markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { ESString } from "../string/String";
import { ESNumber, isESNumber, Undefined } from "../types";
import { createOpaqueBuiltinModule } from "./opaque";

// Query the launch descriptors, never the analyzer's terminal. Missing
// descriptor facts cannot establish a negative answer.
export function createTTYModule(pipes: ReadonlyArray<"stdout" | "stderr"> = []) {
  const tty = createOpaqueBuiltinModule("tty");
  const descriptors = new Set<number>(pipes.map(name => name === "stdout" ? 1 : 2));
  const isatty = markUnsupportedBoundaryObject(Object.assign(createHostFunction("tty.isatty",
    (call, context) => withValue(call.args[0] || Undefined, context, (fd, current) =>
      captureExecutionBoundary(current, () => {
        // Node checks Number.isInteger and signed int32 range without
        // coercing the argument. A valid undeclared fd remains unknown.
        const kind = (fd as {type?:string}).type;
        if (kind && ["undefined","null","string","boolean","object","array","function"].includes(kind)) {
          return [ESBoolean(false), current];
        }
        if (isESNumber(fd) && typeof fd.value === "number" &&
            (!Number.isInteger(fd.value) || fd.value < 0 || fd.value > 0x7fffffff || descriptors.has(fd.value))) {
          return [ESBoolean(false), current];
        }
        throw new UnsupportedAnalysisError("tty.isatty requires a declared pipe descriptor");
      }))), {
    properties: { name: ESString("isatty"), length: ESNumber(1) },
    nonConstructible: false,
    unmodeledConstruct: "tty.isatty construction",
    unknownProperties: "tty.isatty metadata",
    modeledInheritedProperties: ["call"],
    unmodeledPropertyWrites: ["call", "length", "name"],
    unmodeledOwnPropertyInspection: "tty.isatty descriptors"
  }));
  tty.properties.isatty = isatty;
  tty.unmodeledPropertyWrites = ["isatty"];
  return tty;
}
