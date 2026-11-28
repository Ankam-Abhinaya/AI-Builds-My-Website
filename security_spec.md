# Security Specification — AI Builds My Website

## 1. Data Invariants
1. **Owner Isolation**: Every `/projects/{projectId}` document belongs to a single verified `ownerId` (`request.auth.uid`). No user can read, list, update, or delete another user's project.
2. **Project Independence**: Updating or deleting `/projects/{projectId}` can never mutate another project or reassign `ownerId` or `id`.
3. **Asset & Chunk Isolation (Master Gate)**: Every `/projects/{projectId}/assets/{assetId}` and `/chunks/{chunkId}` document requires parent `/projects/{projectId}` to exist and match `ownerId == request.auth.uid`, with strict size limits (`<= 850000` chars per chunk, `sizeBytes <= 15MB`) and no public reads.
4. **Public/Private Split**: Private business details (PDFs, price lists, AI analysis, unpublished drafts) stay in `/projects/{projectId}`. Public visitors only read `/publishedSites/{slug}` and explicitly published photo media `/publishedSites/{slug}/media/{mediaId}` via exact `get` (never `list`).
5. **Master Gate on Inquiries**: Visitor inquiries under `/publishedSites/{slug}/inquiries/{inquiryId}` require the parent published site to exist, must match the parent's `ownerId`, and can only be listed/deleted by that `ownerId`.
6. **Temporal Integrity**: `createdAt`, `updatedAt`, and `publishedAt` must match `request.time` on writes; `createdAt` is immutable on updates.

## 2. The "Dirty Dozen" Payloads (Rejected by Rules)
1. **Unauthenticated Project Create**: `{ id: "prj_1", ownerId: "user_a", ... }` with `request.auth == null` -> `PERMISSION_DENIED`.
2. **Identity Spoofing on Create**: Signed-in as `user_b`, sending `ownerId: "user_a"` -> `PERMISSION_DENIED`.
3. **Cross-Owner Read/List**: Signed-in as `user_b`, querying `/projects` without `where('ownerId', '==', 'user_b')` -> `PERMISSION_DENIED`.
4. **Shadow/Ghost Field Injection**: Creating `/projects/prj_1` or `/projects/prj_1/assets/fil_1` with extra key `isAdmin: true` -> `PERMISSION_DENIED`.
5. **Path ID Poisoning**: Creating `/projects/../../../etc` or >128 char ID -> `PERMISSION_DENIED`.
6. **Owner Reassignment on Update**: Updating `/projects/prj_1` changing `ownerId` -> `PERMISSION_DENIED`.
7. **Client Timestamp Forgery**: Creating `/projects/prj_1` or `/projects/prj_1/assets/fil_1` with backdated `createdAt` != `request.time` -> `PERMISSION_DENIED`.
8. **Invalid Status Value**: Setting `status: "archived"` (outside `['draft', 'published']`) -> `PERMISSION_DENIED`.
9. **Unverified Email Write**: Signed-in user with `email_verified == false` writing `/projects/prj_1` or uploading an asset -> `PERMISSION_DENIED`.
10. **Public Site & Media Enumeration**: Calling `list` on `/publishedSites`, `/publishedSites/{slug}/media`, or chunk subcollections -> `PERMISSION_DENIED`.
11. **Oversized Chunk / Denial of Wallet**: Writing chunk `data` > 850,000 chars or `sizeBytes` > 15MB -> `PERMISSION_DENIED`.
12. **Cross-Project Asset Write**: Writing `/projects/prj_other/assets/fil_1` while signed-in as `user_b` -> `PERMISSION_DENIED`.
