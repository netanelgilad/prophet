# P084 review

Codex p075_reduce checked the [pinned Node sources](review-upstream.json).
Root initially handled declared pipes. After checking the integer test in
lib/tty.js, root reproduced the invalid descriptor gap and extended the
model before [final review](independent-review.json) at 2610df2. Replayed
as e00a4f6 on b17956c with identical executable files. See [validation](evidence.json).
