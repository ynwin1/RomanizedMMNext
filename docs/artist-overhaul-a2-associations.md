# Repair artist links

Admin → Artists → Artist health is the cleanup screen. **Fix existing artist links** updates a bounded batch of verified links; expand the artist list to fix one artist at a time. Suggestions based on a unique name match require the admin to review the songs and explicitly confirm the link. Unresolved or conflicting credits are listed under songs needing review with a reason and edit link. The detailed audit is separate; optional profile metadata is not a broken link.

Repairs work per credit, not all-or-nothing per song. An unrelated unresolved credit or extra legacy field does not block an otherwise verified link. No fuzzy name, conflicting ID, mismatched artist name or duplicate credit is guessed. Only the selected credit's slug and permanent ID are updated, and reverse song references are added in the same version-guarded MongoDB transaction. The full observed credit array is fingerprinted; stale evidence aborts the transaction. No unrelated credit, metadata or legacy reverse reference is removed.

Batches are limited to 20 songs. Transactions require MongoDB replica-set/Atlas support. No AI calls or automatic production migration.
