---
name: Host-routing test client
description: An environment-specific constraint for exercising exact-host agency routing.
---

Use Node's `http.request` when a test needs to send an explicit Host header to a loopback server.

**Why:** In this workspace's Node fetch runtime, the attempted Host override did not reach the router as intended; requests selected the loopback host instead. A lower-level HTTP request preserved the header and exercised the intended tenant boundary.

**How to apply:** For agency-host routing tests, connect to the test server's loopback address while explicitly setting Host to the configured agency hostname. Do not weaken hostname validation to accommodate a test client's header behavior.
