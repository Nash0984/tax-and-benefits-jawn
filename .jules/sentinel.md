# Historical security notes

The date and findings below are preserved from an earlier note, not evidence of
the current security posture. Verify current headers, cookies and tests before
repeating a fix or claiming a vulnerability.

## 2024-11-09 - Ensure Security Headers and Secure Cookies

**Vulnerability:** Found that Strict-Transport-Security (HSTS) was missing from the security headers, and the session cookies were missing the Secure flag, despite HttpOnly and SameSite=Strict being properly configured.
**Learning:** For public tools (even if originally built for local testing), HTTP headers and cookies must enforce HTTPS implicitly. The Secure flag avoids cookies being transmitted in plaintext.
**Prevention:** Make sure all security configurations in local server templates enforce Secure flags for cookies and include HSTS by default to ensure defense in depth for production deployments.
