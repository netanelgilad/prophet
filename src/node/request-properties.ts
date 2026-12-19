// Own and inherited public string keys of a fresh server IncomingMessage
// (Node 24.21.0). The live request spec checks the full prototype chain.
// The previously modeled URL cache is an application field on a fresh
// request. Other leading underscores and numeric keys remain unmodeled.
const reserved = new Set(`
  aborted addListener client closed complete compose connection constructor
  destroy destroyed drop emit errored eventNames every filter find flatMap
  forEach getMaxListeners hasOwnProperty headers headersDistinct httpVersion
  httpVersionMajor httpVersionMinor isPaused isPrototypeOf iterator
  joinDuplicateHeaders listenerCount listeners map method off on once pause
  pipe prependListener prependOnceListener propertyIsEnumerable push rawHeaders
  rawListeners rawTrailers read readable readableAborted readableBuffer
  readableDidRead readableEncoding readableEnded readableFlowing
  readableHighWaterMark readableLength readableObjectMode reduce
  removeAllListeners removeListener resume setEncoding setMaxListeners
  setTimeout signal socket some statusCode statusMessage take toArray
  toLocaleString toString trailers trailersDistinct unpipe unshift upgrade
  url valueOf wrap
`.trim().split(/\s+/));

export function isRequestExtension(name: string): boolean {
  return (name === "_parsedUrl" || /^[A-Za-z][A-Za-z0-9]*$/.test(name)) && !reserved.has(name);
}
