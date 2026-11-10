---
name: Browser verification availability
description: A fallback when the documented testing callback and actual runtime capabilities differ.
---

Check actual browser-testing capability before relying on the documented testing subagent.

**Why:** On 2026-11-10, the available testing skill described a testing-kind subagent, but the callback rejected that kind. The installed Chromium browser and its DevTools protocol still supported interactive authentication and upload verification without installing dependencies.

**How to apply:** Recheck capability in future sessions rather than assuming the callback remains unavailable. If it is rejected, use the installed browser with isolated test profiles and synthetic accounts. Do not bypass application authentication or change real staff credentials for screenshots.
