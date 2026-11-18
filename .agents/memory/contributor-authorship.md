---
name: Contributor and authorship boundaries
description: Represent project authorship accurately and verify agent-produced changes.
---

The owner is the project's only human contributor and has authored all code by directing AI coding agents since September 2025. AI agent runs have contributed implementation; do not imply that the owner personally typed every line or that Git author metadata identifies which agent generated or reviewed code. Do not invent additional human contributors.

**Why:** The owner directs and authors the work while AI agents implement it. Treating commit metadata as proof of independent human review, or incorrectly limiting the history to one agent, misstates project authorship and can leave code unverified.

**How to apply:** Describe the owner as the human author directing AI implementation since September 2025. Attribute a particular change to a specific agent only when the conversation or reliable records establish that. Independently verify code and configuration with appropriate tests and technical review; explain conclusions and limits in plain language. Do not expect the owner to certify software engineering details.
