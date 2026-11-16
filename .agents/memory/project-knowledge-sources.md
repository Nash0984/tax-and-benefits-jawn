---
name: Project knowledge sources
description: Keep live implementation evidence, owner decisions, research, memory, and task history in their distinct homes.
---

Use the category-specific sources in [the project knowledge map](../../docs/engineering/knowledge-sources.md). Current code, configuration, and tests establish implementation facts; `CLAUDE.md` records product decisions and research pointers; research and portfolio inventories are evidence leads, not live capability claims; the task list records current work. Preserve dated snapshots, but label them and verify conflicts rather than treating them as current.

**Why:** Older status notes and handoffs can predate substantial implementation changes, while owner decisions and research context must remain available without being mistaken for runtime evidence.

**How to apply:** Before describing a capability or repeating research, follow the map to the source for that claim and identify whether it is current, historical, or unverified.

Memory is context, not a second task queue or an independent completion gate. Product ambitions establish direction; the accepted task establishes the work and its completion criteria. Do not silently add new prerequisites, reinterpret development as demo-only scope, or substitute a sequence of isolated improvements for completing the accepted integration.

**Why:** Broad discovery and safety reminders can otherwise be misread as instructions to restart research or wait for live approvals even when the current work is authorized synthetic development.

**How to apply:** Check relevant memory once, reconcile conflicts with current instructions and evidence, then continue from recorded progress. Reopen a verified result only when its inputs changed or a concrete defect emerged. Track progress and unresolved task criteria in the task's existing work records, not memory; an unrelated blocked capability does not block all other work.
Task record state, product direction, and current implementation are separate facts. A task marked Merged means that task's work reached the main project; it does not prove every broader product goal or acceptance criterion is complete. Archived follow-up suggestions are not evidence of user rejection or feature completion. Compare the live task record, its acceptance criteria, current source/tests, and current portfolio evidence before selecting a continuation; never treat an old handoff as current status.

**Why:** A broad integration can be merged as a milestone while the owner continues the product, and archived suggestions can mislead later work.

**How to apply:** Start implementation audits with Git history and current source/tests. Treat project-task records as a separate lifecycle index, not evidence of which files or features landed. Map tasks to commits only when explicit metadata proves the link; otherwise report that the mapping is unknown. A merged task may be one milestone within continuing product work, and archived suggestions do not establish rejection or completion.
