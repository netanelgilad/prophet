import { Any, TESBoolean } from "../types";

// Keep key/value pairs together across a join. Absence on one path is not
// equivalent to a present entry whose value happens to be undefined.
export type MapEntries = ReadonlyArray<{ key: Any; value: Any }>;
export type MapData =
  | { kind: "entries"; entries: MapEntries; weak?: true }
  | { kind: "choice"; condition: TESBoolean; consequent: MapData; alternate: MapData };

export const emptyMapData: MapData = { kind: "entries", entries: [] };

export function mergeMapData(condition: TESBoolean, consequent = emptyMapData, alternate = emptyMapData): MapData {
  return consequent === alternate ? consequent : { kind: "choice", condition, consequent, alternate };
}
