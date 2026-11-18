---
name: Follow-up task threshold
description: Project-specific guidance for deciding whether work belongs in a separate follow-up.
---

**Rule:** The owner's preference is to finish accepted requirements and appropriate verification rather than replace them with a growing suggestion backlog. Follow-ups must not be used to move unfinished in-scope work elsewhere. Prefer genuinely critical, actionable, out-of-scope work that cannot reasonably be completed within the accepted task; follow the current task workflow when presenting suggestions.

**Why:** The project owner considers every suggested task needed rather than optional and wants assigned tasks completed fully rather than split across follow-ups without a clear reason.

**How to apply:** Before proposing any follow-up, check whether the work is required by the current task and can be completed now. Finish it inline when it is; otherwise propose only the critical, out-of-scope blocker or requirement.

In Build mode, a scan is not complete when it only reports findings. Fix safe,
in-scope issues and add regression coverage; distinguish exploitable defects
from scanner false positives or intentionally guarded behavior. An explicit
no-go blocks only the declined high-risk action, not unrelated safe fixes.

**Why:** The owner corrected a report-only response and expected actionable
engineering findings to be handled in the active build task.

**How to apply:** Implement and verify the safe findings inline, preserve
user-approved capabilities, and clearly retain only the decision-gated blocker.

For older suggested task drafts:

**Rule:** The agent's follow-up-retraction action applies only to proposals
created from the currently assigned task. Do not treat it as a general archive
operation for drafts created by other tasks.

**Why:** A scope mismatch is rejected without changing those draft records, so
claiming they were cleared would leave the task board misleading.

**How to apply:** Verify the exact task refs and states before and after an
archive attempt. If the supported action rejects unrelated drafts, stop and
direct the owner to archive them in the task board.
