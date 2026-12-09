---
name: White-label agency packs
description: Use white-label agency packs across the entire project instead of hard-coding jurisdiction or agency specifics.
---

Use white-label agency packs across the entire project rather than hard-coding jurisdiction-specific or agency-specific forms, questions, guidance, or routes in application code.

**Why:** The owner explicitly stated that agency packs apply across the entire project and that the whole platform is white-label as part of the rules-as-code philosophy.

**How to apply:** Keep shared engines, UI screens, and routes jurisdiction-agnostic; store state- and agency-specific configurations in data-driven agency packs (such as config/agency-packs/) paired with database-backed agency registry authority records and installed shared rules.
