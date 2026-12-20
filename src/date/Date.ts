import { withValue } from "../conversion/toString";
import { createHostFunction, HostModel } from "../effects";
import { ESFunction } from "../Function/Function";
import { createError } from "../error/Error";
import { calleeAccessor } from "../Function/arguments-callee";
import { boxedPrimitive } from "../Function/boxing";
import { functionDefinition } from "../Function/definition";
import { ordinaryPrototype } from "../Object/setPrototypeOf";
import { symbolDescription } from "../Object/symbol-value";
import { isOpaqueReference, opaqueReference } from "../execution-context/opaque-reference";
import { hasInstanceSymbol } from "../Object/wellKnownSymbols";
import { markUnsupportedBoundaryObject, UnsupportedAnalysisError } from "../execution-context/analysis-failure";
import { BranchResult } from "../execution-context/branches";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { ESObject, TESObject } from "../Object";
import { ESString } from "../string/String";
import { Any, ESNumber, isArray, isESBoolean, isESNull, isESNumber, isESString, isUndefined, ThrownValue } from "../types";

// ECMAScript TimeClip: a Date time value is an integral millisecond count
// within +/- 8.64e15 of the epoch. Observed fractional counts truncate the
// same way new Date(milliseconds) clips.
function timeClip(milliseconds: number): number {
  if (typeof milliseconds !== "number" || Math.abs(milliseconds) > 8.64e15) return NaN;
  return Math.trunc(milliseconds) + 0;
}

// Invalid guest dates are allowed, invalid file observations are not.
export function validateDateMilliseconds(milliseconds: number): number {
  const clipped = timeClip(milliseconds);
  if (Number.isNaN(clipped)) {
    throw new Error("Date observations require finite milliseconds within the ECMAScript Date range");
  }
  return clipped;
}

const dateValues = new WeakMap<object, number>();

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Howard Hinnant's proleptic Gregorian conversion, inverted: days since
// 1970-01-01 to [year, zero-based month, day of month]. Pure arithmetic over
// the integral day count; no timezone or host clock involvement.
function civilFromDays(days: number): [number, number, number] {
  const z = days + 719468;
  const era = Math.floor(z / 146097);
  const dayOfEra = z - era * 146097;
  const yearOfEra = Math.floor((dayOfEra - Math.floor(dayOfEra / 1460) +
    Math.floor(dayOfEra / 36524) - Math.floor(dayOfEra / 146096)) / 365);
  const year = yearOfEra + era * 400;
  const dayOfYear = dayOfEra - (365 * yearOfEra + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100));
  const monthPrime = Math.floor((5 * dayOfYear + 2) / 153);
  const day = dayOfYear - Math.floor((153 * monthPrime + 2) / 5) + 1;
  const month = monthPrime + (monthPrime < 10 ? 3 : -9);
  return [month <= 2 ? year + 1 : year, month - 1, day];
}

// Split at UTC midnight using floor, including the final millisecond
// before the epoch. Only clipped integral time values reach this helper.
function utcParts(milliseconds: number) {
  const day = Math.floor(milliseconds / 86400000);
  const time = milliseconds - day * 86400000;
  const [year, month, date] = civilFromDays(day);
  const clock = pad(Math.floor(time / 3600000)) + ":" + pad(Math.floor(time / 60000) % 60) +
    ":" + pad(Math.floor(time / 1000) % 60);
  return {day, year, month, date, clock, fraction: time % 1000};
}

function pad(value: number, width = 2) {
  return String(value).padStart(width, "0");
}

function isoDate(milliseconds: number) {
  if (Number.isNaN(milliseconds)) return ThrownValue(createError("RangeError", ESString("Invalid time value")));
  const {year, month, date, clock, fraction} = utcParts(milliseconds);
  const years = year >= 0 && year <= 9999 ? pad(year, 4) : (year < 0 ? "-" : "+") + pad(Math.abs(year), 6);
  return ESString(`${years}-${pad(month + 1)}-${pad(date)}T${clock}.${pad(fraction, 3)}Z`);
}

// Date.prototype.toUTCString as implemented by the pinned host, e.g.
// "Thu, 01 Jan 1970 00:00:00 GMT": four-digit padded years inside 0000-9999
// (negative ones signed, "-0001"), plain natural years outside. Deterministic
// UTC only.
export function utcDateString(milliseconds: number): string {
  if (Number.isNaN(milliseconds)) return "Invalid Date";
  const {day, year, month, date, clock} = utcParts(milliseconds);
  const weekday = WEEKDAYS[(((day + 4) % 7) + 7) % 7];
  const years = (year < 0 ? "-" : "") + pad(Math.abs(year), 4);
  return `${weekday}, ${pad(date)} ${MONTHS[month]} ${years} ${clock} GMT`;
}

function unsupported(detail: string): never {
  throw new UnsupportedAnalysisError(`Date analysis is not yet supported: ${detail}`);
}

function operation(name: string, model: HostModel) {
  const method = Object.assign(createHostFunction(`Date.prototype.${name}`, model), {
    unknownProperties: `Date.prototype.${name} function API`, modeledInheritedProperties: ["call", "apply", "prototype"],
    unmodeledOwnPropertyInspection: `Date.prototype.${name} descriptors`,
    unmodeledPropertyReads: ["caller", "arguments"],
    unmodeledPropertyWrites: ["name", "length", "caller", "arguments", "call", "apply", "prototype"]
  });
  Object.assign(method.properties, { name: ESString(name), length: ESNumber(0) });
  return opaqueReference(markUnsupportedBoundaryObject(method));
}

// Borrowing a method cannot transfer the time slot. Only established
// incompatible receivers throw in guest code. Opaque host objects may be Dates.
function dateMethod(name: string, produce: (milliseconds: number) => Any) {
  return operation(name, (call, context) =>
    withValue(call.receiver, context, (receiver, branch) => {
      const milliseconds = dateValues.get(receiver);
      if (milliseconds !== undefined) return [produce(milliseconds), branch];
      if (receiver === datePrototype || isUndefined(receiver) || isESNull(receiver) ||
          isESNumber(receiver) || isESString(receiver) || isESBoolean(receiver) ||
          symbolDescription(receiver) !== undefined || boxedPrimitive(receiver) || calleeAccessor(receiver) ||
          (!isOpaqueReference(receiver) && (isArray(receiver) || ordinaryPrototype(receiver) ||
            functionDefinition(receiver) || (receiver as {argumentsData?:boolean}).argumentsData))) {
        // The host-specific display of an arbitrary receiver is not known.
        const message = name === "getTime" ? ESString("this is not a Date object.") : ESString();
        return [ThrownValue(createError("TypeError", message)), branch];
      }
      return unsupported("Date methods borrowed by an unmodeled receiver");
    }));
}

let datePrototype: TESObject | undefined;

function getDatePrototype(): TESObject {
  if (!datePrototype) {
    datePrototype = opaqueReference(markUnsupportedBoundaryObject(Object.assign(ESObject(undefined, "unmodeled"), {
      modeledPrototype: true,
      unmodeledPropertyWrites: ["constructor", "getTime", "toUTCString", "toISOString"],
      unknownProperties: "Date prototype API",
      unmodeledOwnPropertyInspection: "Date prototype descriptors"
    })));
    datePrototype.properties.toISOString = dateMethod("toISOString", isoDate);
    datePrototype.properties.getTime = dateMethod("getTime", milliseconds => ESNumber(milliseconds));
    datePrototype.properties.toUTCString = dateMethod("toUTCString", milliseconds => ESString(utcDateString(milliseconds)));
  }
  return datePrototype;
}

/** A numeric Date carries a TimeClip result, including NaN for invalid dates. */
export function boundedDate(milliseconds: number): TESObject {
  // Marked so reached unmodeled Date fields stop as retained typed boundaries
  // beside their siblings, never as host failures losing state.
  const result = markUnsupportedBoundaryObject(Object.assign(ESObject(), {
    prototype: getDatePrototype(), modeledPrototype: true,
    unknownProperties: "Date instance fields",
    modeledInheritedProperties: ["constructor", "getTime", "toUTCString", "toISOString"],
    unmodeledOwnPropertyInspection: "Date instance descriptors",
    unmodeledPropertyWrites: ["__proto__"]
  }));
  dateValues.set(result, timeClip(milliseconds));
  return result;
}

// Function calls and zero-argument construction require an environment
// clock. A single concrete number needs neither that clock nor a timezone.
export function createDateConstructor() {
  const ctor = ESFunction(function*() {
    return unsupported("Date() requires a clock and timezone");
  });
  const prototype = getDatePrototype();
  Object.assign(prototype.properties, {constructor: ctor});
  Object.assign(ctor.properties, {prototype, name: ESString("Date"), length: ESNumber(7)});
  return opaqueReference(markUnsupportedBoundaryObject(Object.assign(ctor, {
    modeledPrototype: true, knownAbsentOwnSymbols: [hasInstanceSymbol],
    unknownProperties: "Date constructor API",
    modeledInheritedProperties: ["call", "apply"],
    unmodeledPropertyWrites: ["prototype", "name", "length", "call", "apply"],
    unmodeledOwnPropertyInspection: "Date constructor descriptors",
    construct: (args: Any[], context: TExecutionContext): BranchResult => {
      if (args.length !== 1) return unsupported("construction requires a single numeric timestamp");
      return withValue(args[0], context, (value, branch) => {
        if (!isESNumber(value) || typeof value.value !== "number") {
          return unsupported("construction requires a known numeric timestamp");
        }
        return [boundedDate(value.value), branch];
      });
    }
  })));
}
