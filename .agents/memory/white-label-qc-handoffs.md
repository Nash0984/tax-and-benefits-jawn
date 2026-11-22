---
name: White-label QC handoffs
description: Treat portfolio systems as adapter clients and distinguish test data from functioning workflows.
---

For a white-label integration, specify exactly which system is connected and
use an adapter the same way a prospective client would. Describe which records
are test data without implying the functioning workflow itself is simulated.

**Why:** The owner asked for this distinction when explaining how the product
works and when deciding what the integration should do.

**How to apply:** Identify the producer separately from federal endpoints and
client systems. Keep its protocol and schema behind an adapter, and name what
the actual test exercised without claiming live agency or federal use.

Linking a released SNAP finding to a particular eligibility case belongs to an
agency-designated release operator. QC owns the frozen record and federal file;
the eligibility case owns payment follow-up once the records are linked.

**Why:** The owner explicitly chose designated release operators, with plain
language controls on both ends. Reporting a QC result is not the same act as
restoring a household's benefits.

**How to apply:** Keep shared references separate from case evidence. Do not
make an agency wait for federal reporting to act on an independently established
loss, and do not duplicate the payment verification workflow across connected
products.
