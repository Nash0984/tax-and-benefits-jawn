---
name: Drive evidence uploads
description: Preserve user-authorized task artifacts without inheriting unintended access or silently corrupting data.
---

Check the intended Drive folder's actual sharing permissions before uploading internal evidence. Check stored checksums before recording an upload as preserved.

**Why:** Some research folders permit anyone with the link to edit. Also, encoded binary streamed through command output was altered before upload even when no truncation was reported; the Drive upload succeeded but the stored bytes were wrong.

**How to apply:** Use an owner-only folder when preserving internal task evidence unless the user authorizes another audience. Move binary data as small encoded file reads, verify the original hash inside the upload process, and compare Drive's returned size and checksum. Do not rely on an upload status alone.
