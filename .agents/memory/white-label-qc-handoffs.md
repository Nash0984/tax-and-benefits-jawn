---
name: White-label QC handoffs
description: Treat portfolio systems as adapter clients and label the data, not the functioning workflow, synthetic.
---

For a white-label integration, specify exactly which system is connected and
use an adapter the same way a prospective client would. Only the data should
be labeled synthetic when a real handoff is tested with synthetic data.

**Why:** The owner asked for this distinction when explaining how the product
works and when deciding what the integration should do.

**How to apply:** Identify the producer separately from federal endpoints and
client systems. Keep its protocol and schema behind an adapter, and name what
the actual test exercised without claiming live agency or federal use.
