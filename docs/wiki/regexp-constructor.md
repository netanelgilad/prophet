# RegExp constructor lessons (P058)

Implementation status/evidence: [task](../agent-tasks/P058-regexp-constructor/task.md),
[review](../agent-tasks/P058-regexp-constructor/review.md),
[boundary contract](../regexp-constructor.md).

- IsRegExp and private brand differ. Symbol.match=false suppresses call identity
  but branded cloning still copies internal source/flags. An unbranded regexp-like
  object can be returned unchanged by the call shortcut.
- Capture newTarget.prototype before conversions, but do not mutate one allocated
  raw object across conversion forks. Materialize independent completed identities;
  internal immutable fields must not acquire the last visited branch's data.
- Resolve finite property choices before undefined-default handling. Default empty
  source differs from an object conversion returning the text "undefined".
- Invalid flags follow both conversions and precede pattern validity/budget checks.
  Unknown or oversized pattern text cannot suppress a later definite flag error.
- A limited matcher parser is not a general syntax validator. Valid unsupported
  patterns must not become guest SyntaxErrors. Pin Unicode/backend semantics.
- An upstream parser is not automatically identical to the target runtime. The
  independent audit found V8 saturating huge quantifier bounds differently from
  regexpp; preserve that domain as unsupported until deliberately modeled.
- Conservative raw guards can be safer to audit than a second partial lexer.
  Record their harmless-pattern exclusions precisely; never call them language
  restrictions or exact nesting support.
- Keep original package completion requirements when a new blocker appears. P058
  moves unchanged sirv to HTML string +=; it does not satisfy the original request
  scenario by substituting a non-HTML file.
