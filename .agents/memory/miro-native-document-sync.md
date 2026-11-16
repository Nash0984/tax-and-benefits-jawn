---
name: Miro native document updates
description: Safe repeatable updates to Miro native documents and their embedded tables.
---

For edits to an existing Miro native table, preserve the table widget's
`data-miro-id`, every header's `data-field-id`, and each existing row's
`data-record-id`. Never invent IDs. New columns and rows omit IDs; removals use
the explicit deletion marker. If a source table changes its column or row count,
reconcile the mapping before sending an update rather than silently creating or
dropping records.

**Why:** Replacing a nested table without its field and record IDs can create
duplicate columns or duplicate table widgets. A failed write does not prove the
board stayed unchanged, so verify the saved board before retrying.

**How to apply:** Read the target document first, map its IDs to stable source
tables, send the smallest valid edit, then read back and compare widget, field,
row, and content counts. Miro recalculates a native document's rendered height;
use returned `data-rendered-bounds` to check sibling documents for overlap.
