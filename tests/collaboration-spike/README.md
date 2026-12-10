# Isolated collaboration proof

This is a phase-1 feasibility harness, not the notes application or a deployable
collaboration service. Its dependencies and lockfile are intentionally separate
from the app. No production source, credentials, database or Railway service is
used.

From the repository root on Windows:

```powershell
npm.cmd ci --prefix 'tests\collaboration-spike'
npm.cmd test --prefix 'tests\collaboration-spike'
npm.cmd run build --prefix 'tests\collaboration-spike'
```

Requires Node 22.12+ and installed Edge on Windows. On other platforms, install
the harness's Playwright Chromium browser before running. PostgreSQL refuses
root execution; run as a normal user. The harness never creates OS users.

The test starts real PostgreSQL and loopback-only Vite/Hocuspocus services on
temporary ports. PostgreSQL uses a uniquely named temporary data directory,
which is removed after shutdown. The database launcher is the explicitly pinned
test-only `embedded-postgres@17.12.0-beta.19`; that wrapper uses prerelease
versioning around PostgreSQL 17.12 binaries. It is not a production dependency
or a proposal to replace Railway PostgreSQL.

The browser fixture imports supported legacy HTML once, then exercises
concurrent text/bold, empty lines, relative carets, local undo, Chromium IME
composition with a remote edit, read-only rejection, blocked localStorage,
commit-before-broadcast, failed/overlapping saves, delete-only edits with an
unchanged Yjs state vector, duplicate/lost acknowledgements, reconnect and
an abruptly killed collaboration process. A JSON artifact records the database
version, fixture size and run time. The runtime excludes no deliberate fault
delays and is not an edit-latency benchmark. A separate two-client,
5,120-character/20-edit sample enforces a coarse 500 ms p95 gate for durable
acknowledgement plus peer apply on loopback. `build` enforces a 150 KiB gzip
JavaScript budget. Neither is a production performance promise.

`beforeSync` journals missing binary updates before Hocuspocus applies or
broadcasts them. Save barriers flush the provider's buffered frames and
acknowledge a specific client generation only after PostgreSQL commits its
receipt/checkpoint. Duplicate barriers return the original receipt. Provider
sync status alone is not used as durable-save feedback. Checkpointing at every
barrier is fixture instrumentation; production receipts should reference the
accepted journal cursor without serializing the full note again.
The fixture's single write queue is also intentionally small-scope; production
needs per-note sequencing and the transactional ordering described in the plan.

Fixture tokens and SQL tables are deliberately minimal. Production identity,
transactional ACL/revocation checks, schema validation, restore fencing,
compaction, structural commands, multi-instance operation, real OS IMEs and
large-board performance are **not** proven here. See `Live sync plan.md` for
those implementation/rollout gates. Do not copy fixture authentication into
production. The launcher can print an exit-hook warning when Playwright exits;
the test explicitly stops its owned database/services before then.

The selected collaboration libraries are MIT-licensed. The lockfile also
contains permissive dependency licenses and MPL-2.0 build-tool code; preserve
applicable notices and meet file-level source obligations if distributing
modified MPL files. This is a package-license inventory, not a legal opinion.
