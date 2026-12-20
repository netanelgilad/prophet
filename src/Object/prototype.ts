import { propertyKey } from "../operators/hasProperty";
import { symbolDescription } from "./symbol-value";
import { boxedPrimitive, sloppyBoxPrototypes } from "../Function/boxing";
import { missesOpaquePrefix, hasOpaqueDataChain, isOpaqueReference, opaquePrototypeWrites, opaqueStrings } from "../execution-context/opaque-reference";
import { hasOrdinaryName } from "../Object/ordinary-names";
import { unsupportedPropertyError, UnsupportedAnalysisError, ExecutionBudgetError } from "../execution-context/analysis-failure";
import { ESObject, TESObject } from "../Object";
import { ESBuiltinFunction } from "../Function/Function";
import { Any, ESNull, Undefined, Type, ThrownValue, WithProperties, TESBoolean, isESBoolean, isESNumber, isESNull, isUndefined } from "../types";
import { ESString, TESString } from "../string/String";
import { isStackAccessor } from "../error/stack-accessor";
import { bindNormal } from "../evaluate";
import { isObjectValue, withValue } from "../conversion/toString";
import { HeapEntry, getProperties, writeProperty, dataAttributes, ownPropertyPresence, assertModeledOwnAbsence } from "../execution-context/Heap";
import { createError, isNativeError } from "../error/Error";
import { tuple } from "@deaven/tuple";
import { getFunctionPrototype } from "../Function/prototype";
import { assumeInContext, BranchResult, evaluateBranches } from "../execution-context/branches";
import { choiceOf, resolveBoolean, selectValue } from "../symbolic";
import { TExecutionContext } from "../execution-context/ExecutionContext";
import { ESBoolean } from "../boolean/ESBoolean";
import { legacyPrototypeAccessor } from "./getPrototypeOf";
import { collectionField } from "../collection/reflection";

let objectPrototype: TESObject | undefined;

function withModeledStringTag(
  value: Any, context: TExecutionContext,
  continuation: (context: TExecutionContext) => BranchResult, seen: Any[] = []
): BranchResult {
  return withValue(value, context, (object, branch) => {
    // Symbol.toStringTag is inherited. A partial host model anywhere in the
    // prototype chain cannot establish that the property is absent.
    if (seen.length >= 256) throw new ExecutionBudgetError("Object.prototype.toString symbol tag lookup exceeds 256 prototype objects");
    const unknown = (object as WithProperties).unknownProperties;
    // The Boolean and Number intrinsics have no own @@toStringTag. Their remaining
    // unmodeled string methods do not prevent a walk to Object.prototype.
    if (unknown && ((object !== sloppyBoxPrototypes.boolean && object !== sloppyBoxPrototypes.number) || (object as WithProperties).wellKnownSymbols)) {
      throw new UnsupportedAnalysisError(`Unmodeled host Symbol.toStringTag read: ${unknown}`);
    }
    if (seen.includes(object)) throw new UnsupportedAnalysisError("Cyclic prototype graphs are not yet supported");
    if ((object as WithProperties).unmodeledPrototype) throw new UnsupportedAnalysisError("Object.prototype.toString unmodeled symbol tag lookup prototype");
    return withValue(prototypeOf(object, branch), branch, (prototype, after) => {
      if (!isESNull(prototype) && !isObjectValue(prototype)) throw new UnsupportedAnalysisError("Object.prototype.toString invalid symbol tag lookup prototype");
      return isESNull(prototype) ? continuation(after) :
        withModeledStringTag(prototype, after, continuation, seen.concat([object]));
    });
  });
}

export function getObjectPrototype(): TESObject {
  if (objectPrototype) return objectPrototype;
  objectPrototype = { ...ESObject({ ["__proto__"]: legacyPrototypeAccessor() }, "unmodeled"), prototype: ESNull };
  Object.assign(objectPrototype.properties, { toString: ESBuiltinFunction(function*(self, _args, context) {
    return withValue(self, context, (value, branch) => {
      // Object.prototype.toString reads Symbol.toStringTag even when borrowed.
      // Deriving a tag from a partial host model's broad VM type would invent
      // a concrete result, including through an ordinary object's prototype.
      if (symbolDescription(value) !== undefined) return tuple(ESString("[object Symbol]"), branch);
      const type = (value as Type<string>).type;
      if (type === "symbol") throw new UnsupportedAnalysisError("Unclassified symbol tag");
      const slot = boxedPrimitive(value);
      const tag = value === sloppyBoxPrototypes.boolean || (slot && isESBoolean(slot)) ? "Boolean" :
        value === sloppyBoxPrototypes.number || (slot && isESNumber(slot)) ? "Number" :
        (value as { argumentsData?: boolean }).argumentsData ? "Arguments" :
        (value as { errorData?: boolean }).errorData ? "Error" :
        (value as { stringData?: boolean }).stringData ? "String" :
        ({ object: "Object", array: "Array", function: "Function", string: "String",
          number: "Number", boolean: "Boolean", null: "Null", undefined: "Undefined" } as {[key: string]: string})[type];
      if (!tag) throw new Error("Object.prototype.toString requires a modeled value kind");
      return withModeledStringTag(value, branch, after => tuple(ESString("[object " + tag + "]"), after));
    });
  }), valueOf: ESBuiltinFunction(function*(self, _args, context) {
    if (isUndefined(self) || isESNull(self)) return tuple(ThrownValue(createError("TypeError", ESString("Cannot convert null or undefined to object"))), context);
    if ((self as Type<string>).type === "symbol") throw new UnsupportedAnalysisError("Symbol boxing");
    if (!["object", "array", "function"].includes((self as Type<string>).type)) {
      throw new Error("Primitive wrapper objects are not yet supported");
    }
    return tuple(self, context);
  }), hasOwnProperty: ESBuiltinFunction(function*(self, args, context) {
    return bindNormal(propertyKey(args[0] || Undefined, context, "hasOwnProperty"), (key, afterKey) =>
      withValue(key, afterKey, (name, branch) => {
        if (isUndefined(self) || isESNull(self)) return [ThrownValue(createError("TypeError", ESString("Cannot convert null or undefined to object"))), branch];
        if ((self as Type<string>).type === "symbol") throw new UnsupportedAnalysisError("Symbol boxing");
        if (!isObjectValue(self)) throw new Error("Primitive receiver boxing is not yet supported for hasOwnProperty");
        if (typeof (name as TESString).value !== "string") throw new UnsupportedAnalysisError("Property keys require a concrete string");
        const field = collectionField(self, (name as TESString).value as string, branch);
        if (field !== undefined) return [ESBoolean(field !== null), branch];
        const listed = opaqueStrings(self);
        if (listed && listed.includes((name as TESString).value as string)) return [ESBoolean(true), branch];
        const ownership = (self as WithProperties).unmodeledOwnPropertyInspection;
        if (ownership) throw unsupportedPropertyError(self, `Unmodeled host own-property inspection: ${ownership}`);
        const unsupported = (self as WithProperties).unmodeledPropertyReads;
        if (unsupported && unsupported.includes((name as TESString).value as string)) throw unsupportedPropertyError(self, `Unmodeled property presence '${(name as TESString).value}'`);
        const own = ownPropertyPresence(self as WithProperties, (name as TESString).value as string, branch);
        if (own.value !== true && (self as WithProperties).unknownProperties &&
            !((self as WithProperties).modeledInheritedProperties || []).includes((name as TESString).value as string)) {
          throw unsupportedPropertyError(self, "Unmodeled host property presence");
        }
        return evaluateBranches(own, branch,
          after => [ESBoolean(true), after],
          after => {
            assertModeledOwnAbsence(self as WithProperties, (name as TESString).value as string);
            return [ESBoolean(false), after];
          });
      }));
  }) });
  return objectPrototype;
}

// Get, HasProperty and inherited Set must all resume on the live
// Object.prototype after the same proven miss. Do not bypass altered links.
export function resumeAtObjectPrototype(value: Any, name: string, context: TExecutionContext): boolean {
  if (!missesOpaquePrefix(value, name)) return false;
  const model = value as WithProperties;
  if (context.value.heap && context.value.heap.has(value) || model.propertyAccess ||
      Object.prototype.hasOwnProperty.call(model.properties, name)) {
    throw new UnsupportedAnalysisError("Modified opaque prototype chain");
  }
  return true;
}

export function prototypeOf(value: Any, context: TExecutionContext): Any {
  const entry = context.value.heap && context.value.heap.get(value);
  if (entry && entry.functionPrototype) return entry.functionPrototype;
  const explicit = (value as WithProperties).prototype;
  if (explicit) return explicit;
  const type = (value as Type<string>).type;
  if (type === "number" && sloppyBoxPrototypes.number) return sloppyBoxPrototypes.number;
  if (type === "boolean" && sloppyBoxPrototypes.boolean) return sloppyBoxPrototypes.boolean;
  return type === "function" ? getFunctionPrototype() : type === "object" ? getObjectPrototype() : ESNull;
}

// A string list registered on an opaque embedding does not prove the
// absence of inherited descriptors. Object.create can retain an explicitly
// registered parent, but descriptor field conversion needs ordinary lookup.
export function checkCreationChain(value: Any, context: TExecutionContext, allowRegistered: boolean, operation = "Object.create"): void {
  let depth = 0;
  for (let link = value; !isESNull(link); link = prototypeOf(link, context)) {
    if (++depth > 256) throw new ExecutionBudgetError(operation + " exceeds 256 prototype links");
    if (choiceOf(link)) throw new UnsupportedAnalysisError(operation + " requires a concrete prototype chain");
    if (isOpaqueReference(link)) {
      if (allowRegistered && opaquePrototypeWrites(link)) return;
      throw new UnsupportedAnalysisError(operation + " cannot assume opaque prototype descriptors");
    }
  }
}

// Unlike the legacy property-lookup fallback, operations proving prototype
// relationships must reject incomplete host/array links rather than guess.
export function withInternalPrototype(
  value: Any, context: TExecutionContext,
  next: (prototype: Any, context: TExecutionContext) => BranchResult
): BranchResult {
  return withValue(value, context, (object, branch) => {
    const model = object as WithProperties;
    if (model.unmodeledPrototype) throw unsupportedPropertyError(object, `Unmodeled internal prototype: ${model.unmodeledPrototype}`);
    if (model.unknownProperties && !model.modeledPrototype) {
      throw unsupportedPropertyError(object, `Unmodeled host prototype: ${model.unknownProperties}`);
    }
    if ((object as Type<string>).type === "array" && !model.modeledPrototype) {
      throw new Error("Array prototype relationships are not yet supported");
    }
    return withValue(prototypeOf(object, branch), branch, (prototype, after) => {
      if (!isESNull(prototype) && !isObjectValue(prototype)) throw new Error("Invalid internal prototype model");
      return next(prototype, after);
    });
  });
}

// An inherited read-only data property prevents creation on the receiver.
// Overrides exist only on ordinary objects, never on the intrinsic default
// Object.prototype, so an implicit prototype need not be traversed.
export function withDataWrite(
  receiver: WithProperties, name: string, assigned: Any, context: TExecutionContext,
  write: (branch: TExecutionContext) => BranchResult
): BranchResult {
  const visit = (holder: WithProperties, current: TExecutionContext, depth: number): BranchResult => {
    if (depth >= 128) {
      // The existing deep-write shortcut needs two proofs: no heap
      // descriptor for this key, and no opaque inherited-write rules
      // beyond the recursive walk. Inspect only concrete links here.
      const heap = current.value.heap;
      if (heap) for (const entry of heap.values()) {
        if (entry.attributes && entry.attributes.has(name)) {
          throw new ExecutionBudgetError("Assignment descriptor lookup exceeds 128 objects");
        }
      }
      const seen = new Set<Any>();
      let tail: Any | undefined = holder;
      while (tail && !isESNull(tail) && !seen.has(tail)) {
        if (seen.size >= 128 || choiceOf(tail) || opaquePrototypeWrites(tail) ||
            name === "stack" && isNativeError(tail)) {
          throw new ExecutionBudgetError("Cannot rule out inherited write guards beyond 128 objects");
        }
        seen.add(tail);
        const entry: HeapEntry | undefined = heap && heap.get(tail);
        tail = (entry && entry.functionPrototype) || (tail as WithProperties).prototype;
      }
      return write(current);
    }
    // In pinned Node the inherited Error stack setter can update the
    // original Error rather than creating a property on the receiver.
    if (holder !== receiver && name === "stack" && isNativeError(holder)) {
      throw new UnsupportedAnalysisError("Unsupported inherited Error stack assignment");
    }
    const shadows = opaquePrototypeWrites(holder);
    if (shadows) {
      if (holder !== receiver) {
        // Shadowing permissions describe the original native descriptors.
        // A supplied heap can override a writable slot even on a partial chain.
        if (current.value.heap && current.value.heap.has(holder)) {
          throw new UnsupportedAnalysisError("Modified opaque prototype chain");
        }
        if (shadows.has(name)) return write(current);
        if ((hasOpaqueDataChain(holder) || resumeAtObjectPrototype(holder, name, current)) && name !== "__proto__") {
          return visit(getObjectPrototype(), current, depth + 1);
        }
      }
      throw new UnsupportedAnalysisError("Unmodeled prototype write '" + name + "'");
    }
    const attributes = dataAttributes(holder, current);
    const descriptor = attributes && attributes.get(name);
    const entry = current.value.heap && current.value.heap.get(holder);
    const prototype = (entry && entry.functionPrototype) || holder.prototype;
    if (!descriptor && (!prototype || isESNull(prototype))) return write(current);
    return evaluateBranches(ownPropertyPresence(holder, name, current), current,
      own => !descriptor ? write(own) : evaluateBranches(descriptor.writable, own, allowed => {
        if (name !== "stack") return write(allowed);
        return withValue(getProperties(holder, allowed)[name], allowed, (slot, ready) => {
          if (!isStackAccessor(slot)) return write(ready);
          if (holder !== receiver) throw new UnsupportedAnalysisError("Unsupported inherited stack accessor write");
          if (ready.value.formattingStack === holder) throw new UnsupportedAnalysisError("Stack assignment while formatting");
          return [assigned, writeProperty(holder, name, { ...slot, cached: assigned }, ready)];
        });
      },
        denied => denied.value.strict ? [ThrownValue(createError("TypeError", ESString())), denied] : [assigned, denied]),
      absent => !prototype ? write(absent) : withValue(prototype, absent, (next, after) =>
        isESNull(next) ? write(after) : visit(next as WithProperties, after, depth + 1)));
  };
  return visit(receiver, context, 0);
}

// The legacy __proto__ setter is inherited. Treating an assignment as ordinary
// data would leave the internal link stale and make instanceof proofs unsound.
// Own data properties with this spelling remain ordinary writable properties.
export function withoutPrototypeSetter(
  value: Any, context: TExecutionContext, next: (context: TExecutionContext) => BranchResult,
  seen: Any[] = []
): BranchResult {
  return withValue(value, context, (object, branch) => {
    if (seen.length >= 256) throw new ExecutionBudgetError("__proto__ lookup exceeds 256 prototype objects");
    if (object === getObjectPrototype()) throw new UnsupportedAnalysisError("Inherited __proto__ setter is not yet supported");
    if (seen.includes(object)) throw new Error("Cyclic prototype writes are not yet supported");
    return evaluateBranches(ownPropertyPresence(object as WithProperties, "__proto__", branch), branch,
      next, absent => withInternalPrototype(object, absent, (prototype, after) =>
        isESNull(prototype) ? next(after) : withoutPrototypeSetter(prototype, after, next, seen.concat([object]))));
  });
}

// HasProperty does not read values or invoke conversion methods. Keep own
// presence distinct from inherited presence, including after a heap join.
export function hasProperty(value: Any, name: string, context: TExecutionContext, depth = 0): TESBoolean {
  if (depth >= 256) throw new ExecutionBudgetError("Property presence exceeds 256 prototype objects");
  const choice = choiceOf(value);
  if (choice) {
    const knownChoice = resolveBoolean(choice.condition, context.value.knowledge);
    if (knownChoice !== undefined) return hasProperty(knownChoice ? choice.consequent : choice.alternate,
      name, assumeInContext(context, choice.condition, knownChoice), depth);
    return selectValue(choice.condition,
      hasProperty(choice.consequent, name, assumeInContext(context, choice.condition, true), depth),
      hasProperty(choice.alternate, name, assumeInContext(context, choice.condition, false), depth),
      context.value.knowledge) as TESBoolean;
  }
  const object = value as WithProperties;
  if (object.unmodeledPropertyReads && object.unmodeledPropertyReads.includes(name)) {
    throw unsupportedPropertyError(object, `Unmodeled property presence '${name}'`);
  }
  if (resumeAtObjectPrototype(object, name, context)) return hasProperty(getObjectPrototype(), name, context, depth + 1);
  const own = ownPropertyPresence(object, name, context);
  const known = resolveBoolean(own, context.value.knowledge);
  if (known === true) return ESBoolean(true);
  if (object.unknownProperties && !hasOrdinaryName(object, name) && !(object.modeledInheritedProperties || []).includes(name)) {
    throw unsupportedPropertyError(object, `Unmodeled host property presence '${name}'`);
  }
  const prototype = prototypeOf(value, context);
  const inherited = isESNull(prototype) ? ESBoolean(false) :
    hasProperty(prototype, name, assumeInContext(context, own, false), depth + 1);
  return known === false ? inherited : selectValue(own, ESBoolean(true), inherited, context.value.knowledge) as TESBoolean;
}
