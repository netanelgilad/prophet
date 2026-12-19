# P135 — Function reflection and compatible name changes

Retain callable identity and descriptor flags when a guest function receives a new string name. Distinguish omitted and explicitly undefined values.

Codex root implemented name and length reflection and corrected overly conservative symbolic flag handling identified by lookahead_review.
