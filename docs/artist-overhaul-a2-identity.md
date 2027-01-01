# A2.1 — Basic artist identity and aliases

Artist identity already has an immutable Mongo document ID, and the public slug is intentionally immutable. Retain both for every existing record; neither is regenerated when an artist's display name changes.

A basic record can now be created with name and slug alone; song and genre arrays default empty on creation, and photo, type, biography and other metadata can be absent. The full edit form can clear optional fields via the versioned write path. No made-up facts, placeholder image URLs, invented type or genre are required. Bilingual name and alternate names are optional and reviewed by admin. Names/aliases are not globally unique; similar or identical names may represent different musicians.

Admin and public catalogue searches include alternate names and Burmese names using literal matching. The health audit recognizes aliases as candidate evidence and flags collisions; it never automatically binds a name-only credit. The existing public URL and JSON-LD identity remain unchanged.

The legacy artist create API now requires an actual authenticated admin and records the updating actor. Anonymous requests receive 401 and non-admin requests receive 403 before payload parsing or persistence. No other API or route changes. Existing successful admin UI writes remain compatible.

Next: A2.2 dry-run backfill and canonical credit reference planning. Existing data is not modified by this change, and real catalogue repair requires a separately reviewed operation after inspecting actual production audit results.
