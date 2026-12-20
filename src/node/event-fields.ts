// On Node 24.21.0 every own string property of EventEmitter.prototype
// is writable data. Only constructor is non-enumerable. The private
// kCapture symbol is outside both string names and string-key writes.
export const eventEmitterPrototypeNames = Object.freeze([
  "constructor", "_events", "_eventsCount", "_maxListeners", "setMaxListeners",
  "getMaxListeners", "emit", "addListener", "on", "prependListener", "once",
  "prependOnceListener", "removeListener", "off", "removeAllListeners", "listeners",
  "rawListeners", "listenerCount", "eventNames"
]);
