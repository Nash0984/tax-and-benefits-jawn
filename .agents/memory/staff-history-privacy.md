---
name: Staff history privacy
description: Privacy and attribution limits when presenting historical staff access audit events.
---

Show only an explicit staff-event projection, not raw audit rows or free-form details.
Unresolvable historical actor labels must be identified as legacy operators rather than
exposed verbatim; missing account references should remain visibly unavailable.

**Why:** Older audit writers allowed arbitrary operator labels, while newer events reference
local accounts. Historical labels are not a safe identity-provider data boundary. Rewriting
those signed rows to normalize them would destroy audit chain integrity.

**How to apply:** Resolve actor and target references only within the selected agency,
label known system actions explicitly, and preserve stored audit records unchanged.
