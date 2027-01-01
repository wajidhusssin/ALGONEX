# Bot job diagnostics API

`GET /api/bots/jobs/diagnostics` returns an owner-scoped, read-only summary of the authenticated owner's durable staged bot job records (up to 100 newest records).

The endpoint requires a valid ALGONEX workspace bearer token. It does not expose other owners' records, and it never claims, dispatches, retries, updates, or deletes jobs. Expired records remain staged. Worker runtime and trade execution are always reported as disabled.

Response classifications: `PENDING_STAGED`, `EXPIRED_STAGED`, and `INVALID_RECORD`. The `truncated` flag indicates that the 100-record response limit was reached.
