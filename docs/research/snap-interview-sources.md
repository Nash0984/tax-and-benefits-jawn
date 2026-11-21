# Sources for the SNAP test interview

The development interview binds each signed SNAP test filing to the selected agency, its
jurisdiction's published gross-income table, and the independently dated USDA regular
gross-income table. The dates below describe the jurisdiction tables, not the federal fiscal
year. The source is selected on the local date of filing, not on the date a draft was started.
The two comparisons are informational: meeting or exceeding a cutoff does not establish
eligibility, categorical eligibility, or a denial. The local filing is not delivered to the
public agency.

| Test agency | Responsible authority and published jurisdiction table | Dates, inclusive | Monthly gross limit, two people |
| --- | --- | --- | ---: |
| `delaware-demo` | [Delaware DHSS Division of Social Services](https://dhss.delaware.gov/dss/division-of-social-services/snap/) | 2026-10-01 to 2027-09-30 | $3,608 |
| `district-of-columbia-demo` | [DC DHS Economic Security Administration](https://dhs.dc.gov/service/snap-eligibility-requirements) | 2026-10-01 to 2027-09-30 | $3,608 |
| `virginia-demo` | [Virginia DSS and local departments](https://www.dss.virginia.gov/benefit/snap/manual.cgi) | 2026-10-01 to 2027-09-30 | $3,608 |
| `washington-demo` | [Washington DSHS Basic Food](https://www.dshs.wa.gov/categorical-eligibility-basic-food) | 2026-04-01 to 2027-03-31 | $3,607 |
| `oregon-demo` | [Oregon Department of Human Services](https://www.oregon.gov/odhs/food/pages/snap.aspx) | 2026-03-01 to 2027-02-28 | $3,607 |

Store the [reviewed jurisdiction data](../../config/jurisdiction-snap-sources.json) and the
[FY 2027 federal reference](../../rules/snap-fy2027.json) under distinct version IDs. The
[USDA broad-based categorical eligibility table](https://www.fns.usda.gov/snap/broad-based-categorical-eligibility)
describes state options and conditions, not a substitute for a dated dollar table.

The sibling policy bundles, source registry, cross-program spreadsheet, and PDF register
were useful for identifying authorities and candidate rules, not for proving current dollar
amounts. Some older Oregon and Connecticut records list 185%; USDA lists 200%. The new
workflow uses the published Oregon dollar table, not the older imported rule. Connecticut,
Massachusetts, and Maryland were not added: the local reviewed snapshots without an
explicit end date are bounded by their review date. A current, verified version is required
to expand test filing. Other benefit programs are not covered by this SNAP source set.
