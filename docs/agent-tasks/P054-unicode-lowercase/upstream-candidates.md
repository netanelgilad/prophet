# P054 whole-file lowercase candidate audit

Pinned Test262 has27 lowercase files /54 strict/sloppy variants. P009 activated10
files /20 variants; P054 adds4 /8: Final_Sigma_U180E.js, special_casing.js,
special_casing_conditional.js and supplementary_plane.js. No upstream source is
edited. Remaining13 complete files /26 attempts run through the existing harness
in test/unicode-lowercase.spec.ts, with explicit current failure observations:

| Files (under built-ins/String/prototype/toLowerCase) | Reached boundary |
| --- | --- |
| S15.5.4.16_A1_T1.js | Object wrapper |
| S15.5.4.16_A1_T2.js | Boolean wrapper |
| S15.5.4.16_A1_T9.js, S15.5.4.16_A2_T1.js | String wrapper |
| S15.5.4.16_A1_T6.js, S15.5.4.16_A1_T7.js, S15.5.4.16_A1_T8.js | Number.prototype.toLowerCase API guard |
| S15.5.4.16_A1_T14.js | Unhandled guest throw in RegExp constructor/conversion case |
| S15.5.4.16_A8.js, S15.5.4.16_A9.js, S15.5.4.16_A11.js | Direct intrinsic hasOwnProperty metadata |
| S15.5.4.16_A10.js, name.js | Runner rejects propertyHelper.js include |

The whole-file current observations supersede older frontier reasons, not the
historical evidence. In particular, for-in is no longer the first blocker for
A8/A9/A11. Unsupported includes are recorded as runner rejection, never guest
semantics. Future activation must replace these rejection assertions with actual
whole-file success. The46 historical skipped files remain unchanged; these
unselected candidates do not become additional blanket skips.
