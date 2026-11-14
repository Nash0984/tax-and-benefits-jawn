# Historical performance notes

These entries are prior observations, not current implementation facts or active
tasks. Verify the present query and tests before repeating a fix; the entries
below include both an issue and its subsequent resolution.

## YYYY-MM-DD - [N+1 Problem in listConsents]
**Learning:** In `listConsents` in `partnerService.js`, there's an N+1 query issue. It queries `SELECT DISTINCT person_id FROM partner_consents` and then calls `consentsFor(person_id)` for each person, running `SELECT c.*, p.name AS partner_name FROM partner_consents c JOIN partners p ON p.id = c.partner_id WHERE c.person_id = ? ORDER BY c.id ASC` for each person. This causes N+1 queries.
**Action:** The `listConsents` method can be optimized by fetching all necessary data in a single query or rewriting how `consentsFor` works.

## YYYY-MM-DD - [N+1 Problem in listConsents implemented successfully]
**Learning:** `listConsents` used to perform an N+1 query: `SELECT DISTINCT person_id` followed by a query for each person ID inside `consentsFor`. It was successfully refactored to fetch all rows in a single query `SELECT c.*, p.name AS partner_name FROM partner_consents c JOIN partners p ON p.id = c.partner_id ORDER BY c.id ASC`, group them locally with a `Map` mapping `${row.person_id}:${row.partner_id}` to the latest consent row, and then formatting them.
**Action:** The test suite correctly checked the API endpoint behavior, meaning the fix was verified by existing tests seamlessly. Look out for `Array.flatMap` or loops surrounding queries when hunting for N+1s.
