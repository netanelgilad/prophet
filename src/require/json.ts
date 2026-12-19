import { Any } from "../types";
import { parseJSONText } from "../json/data";

// Only module loading strips a leading BOM.
export function parseJSONModule(source: string): Any {
  return parseJSONText(source.replace(/^\uFEFF/, ""));
}
