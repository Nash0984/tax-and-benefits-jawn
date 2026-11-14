---
name: Modular project structure
description: Preserve focused code and knowledge files instead of creating monolithic files.
---

The owner requires no “God files” in application code or project knowledge. Keep distinct responsibilities in focused modules or topic files, with short entry points and indexes linking them together.

For general engineering methods, prefer independently maintained third-party standards, skills, and current official guidance over bespoke project conventions. Treat repository-created audits as project history and discovery evidence; check them against the live code, and document why when a project-specific constraint requires a different approach.

Do not use this repository or sibling implementations as independent proof of engineering correctness. Use external standards and real-world case studies as reference points; existing code establishes what is implemented and what must remain compatible.

The owner describes this as code professionalization: the code was written during the preceding year and has not had outside review. Do not frame the work as converting a legacy system or assume a replacement architecture is needed.

Repository handoffs must be useful to both humans and agents. Prefer linked, focused Markdown guidance and versioned machine-readable metadata, with current Git state generated on demand rather than duplicated into dated status documents.

**Why:** The owner explicitly requires professionally maintained Git and repository state that future agents can reliably understand and use.

**How to apply:** Inspect current status before editing, distinguish a clean working tree from remote synchronization, preserve recoverable history, and keep machine-readable checks read-only and free of credentials.

The owner authorizes deleting true duplicates, not merely similar files.

Every tracked file must be accounted for and governed by explicit standards, with no unexplained exclusions. Historical, generated, legal and hidden files remain maintained; their maintenance methods and validators can differ.

**Why:** The owner explicitly rejected “maintained files” as an exclusion that could conceal neglected repository content.

**How to apply:** Include all tracked paths in accountability checks. State preservation rules and validation limits explicitly; do not conflate parsing, uniform formatting, functional correctness and production readiness.

One visual design language must apply across roles, including platform-owner screens; privileged functionality does not justify separate branding or styling conventions.

**Why:** The owner identified the owner header and account screen as visibly inconsistent even while repository standards checks passed.

**How to apply:** Reuse shared visual primitives and theme tokens, verify rendered screens at multiple widths, and test computed styles where consistency is contractual. File accountability and syntax checks do not establish visual consistency.

**Why:** Duplicate source uploads and captures can be removed without losing unique work when a retained identical copy is confirmed.

**How to apply:** Verify byte equality, retain one accessible copy, check path references, and preserve differing revisions, archives and uncertain material.

**Why:** The owner wants inconsistent, newly authored code brought to professional standards without treating it as old software or reducing its capabilities.

**How to apply:** Prefer focused files and existing modules over central files that accumulate unrelated behavior. Keep instructions, durable decisions, source evidence, and temporary work status separate. Follow recognized, behavior-preserving refactoring and review practices; map responsibilities and callers first, preserve capabilities and interfaces, and validate behavior with tests. Modularity is not permission to reduce product scope.
