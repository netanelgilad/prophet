// Public alphanumeric string keys of a fresh HTTP ServerResponse,
// including its protected native chain, in Node 24.21.0. The real request
// fixture audits the full set. Private, numeric and symbolic keys remain
// outside the domain, as do fields that Node assigns during the response.
const reserved = new Set(`
  addListener addTrailers appendHeader assignSocket chunkedEncoding closed
  connection constructor cork destroy destroyed detachSocket emit end errored
  eventNames finished flushHeaders getHeader getHeaderNames getHeaders
  getMaxListeners getRawHeaderNames hasHeader hasOwnProperty headersSent
  isPrototypeOf listenerCount listeners maxRequestsOnConnectionReached off on
  once outputData outputSize pipe prependListener prependOnceListener
  propertyIsEnumerable rawListeners removeAllListeners removeHeader
  removeListener req sendDate setHeader setHeaders setMaxListeners setTimeout
  shouldKeepAlive socket statusCode statusMessage strictContentLength
  toLocaleString toString uncork useChunkedEncodingByDefault valueOf writable
  writableCorked writableEnded writableFinished writableHighWaterMark
  writableLength writableNeedDrain writableObjectMode write writeContinue
  writeEarlyHints writeHead writeHeader writeInformation writeProcessing
`.trim().split(/\s+/));

export function isResponseExtension(name: string): boolean {
  return /^[A-Za-z][A-Za-z0-9]*$/.test(name) && !reserved.has(name);
}
