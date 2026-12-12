# P079 review

Root merged the corpus additions with P078. The [first review](review-original.json)
by p074_filter found false SyntaxErrors for legacy octal member access.
Root reproduced the issue on 077._1, 077.e1, 077.e+1 and 077.E-1.
These tokens now produce an analysis stop. [Re-review](independent-review.json)
accepted 07ef390 after checking 3,392 generated pairs, key forms,
CommonJS boundaries and the locked survey. Root replayed it onto aa10c10
as 231b517 with identical executable content. See [validation](evidence.json).
