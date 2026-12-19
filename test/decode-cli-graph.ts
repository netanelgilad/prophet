// Transport inspection only: this does not implement snapshot resumption.
export function decodeGraph(graph: any): any {
  const objects = new Map<string, any>();
  for (const node of graph.nodes) objects.set(node.id, node.kind === "map" ? new Map() :
    node.kind === "array" ? new Array(node.length) : node.kind === "execution-context"
      ? { type: "ExecutionContext", value: Object.create(null) } : Object.create(null));
  function decode(value: any): any {
    if (!value || typeof value !== "object") return value;
    if (value.ref !== undefined) {
      if (!objects.has(value.ref)) throw new Error("Dangling graph reference");
      return objects.get(value.ref);
    }
    switch (value.primitive) {
      case "undefined": return undefined;
      case "NaN": return NaN;
      case "Infinity": return Infinity;
      case "-Infinity": return -Infinity;
      case "-0": return -0;
      default: throw new Error("Unknown graph primitive");
    }
  }
  for (const node of graph.nodes) {
    const target = objects.get(node.id);
    for (const [key, value] of node.entries || []) {
      if (node.kind === "map") target.set(decode(key), decode(value));
      else (node.kind === "execution-context" ? target.value : target)[key] = decode(value);
    }
  }
  const roots: any = {};
  for (const [key, value] of Object.entries(graph.roots)) roots[key] = decode(value);
  return roots;
}
