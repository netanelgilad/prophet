# P055 complete normalization candidates

Pinned directory built-ins/String/prototype/normalize has13 files /26 variants.
Seven complete unchanged files activate (14 variants): form-is-not-valid-throws.js,
return-abrupt-from-form.js, return-abrupt-from-this.js, return-normalized-string.js,
return-normalized-string-using-default-parameter.js, this-is-null-throws.js,
this-is-undefined-throws.js.

All6 remaining complete files /12 strict/sloppy attempts are exercised in the
primary spec. return-abrupt-from-form-as-symbol.js and
return-abrupt-from-this-as-symbol.js require Symbol creation/conversion;
return-normalized-string-from-coerced-form.js reaches array form conversion;
length.js, name.js and normalize.js need unsupported propertyHelper.js runner
includes. Preserve each whole-file failure and replace its residual assertion when
support expands. No upstream source edits or new blanket skips. The historical46
skipped-file inventory remains unchanged.
