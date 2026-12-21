# Animal profile photo storage foundation

The photo workflow uses server-side image sanitization and a Cloudinary storage adapter. Photo operations use the existing `AnimalPhoto` table and do not require a schema migration.

## Server environment

Configure these values in the server deployment environment. Do not expose them with a `NEXT_PUBLIC_` prefix or commit their values:

- `CLOUDINARY_CLOUD_NAME`
- `CLOUDINARY_API_KEY`
- `CLOUDINARY_API_SECRET`

The application validates that all three are present and returns a generic configuration error if they are missing or malformed. Configure the values through the deployment platform's secret/environment settings. Local development may use the normal private server environment mechanism, but never commit credentials.

## Upload policy

The validation module accepts JPEG, PNG and WebP based on decoded file content, and requires the declared MIME type and filename extension to match. It rejects empty or malformed input, files over 5 MiB, either dimension over 6000 pixels, and decoded images over 20 megapixels. It re-encodes the accepted image with Sharp so EXIF metadata, including GPS information, is not retained.

The storage adapter fixes Cloudinary parameters server-side and uploads with authenticated delivery. It never uses public delivery as a fallback. Cloudinary signed delivery URLs are reusable bearer URLs: they prove possession of the signature, not that the current browser user is logged in or belongs to the farm. The adapter therefore returns only a same-origin photo-route path for `imageUrl`; it does not generate or expose a signed Cloudinary URL.

## Application-authorized delivery

The route `/api/animals/[animalId]/photo/[format]` checks the authenticated user's active farm and `animals.read` permission on every request, then resolves the animal and primary photo through that farm. It generates a signed authenticated Cloudinary URL for each request, keeps it server-side, fetches the image and streams only JPEG, PNG or WebP bytes back. Fetch redirects are handled manually: only HTTPS redirects to the exact origin returned by the server-configured Cloudinary SDK are followed, with a three-redirect limit. Cross-origin, insecure, malformed and excessive redirects fail closed. The browser receives neither the Cloudinary URL nor credentials, and is never redirected to Cloudinary. Responses use `X-Content-Type-Options: nosniff`, same-origin resource policy and private no-store caching. No public-delivery fallback exists.

The application route—not the Cloudinary signature—enforces login, active membership and farm scope. Cloudinary's signature is a server-side bearer credential used only for the backend fetch. Cloudinary's token/cookie delivery controls are not used.

## Owner workflow and cleanup

The OWNER-only upload/replace/remove actions derive farm and actor from server authorization. Upload validation uses the Phase 3 limits and sanitizer. A **ReadCommitted** transaction locks the farm-scoped animal row with `SELECT ... FOR UPDATE`, replaces the primary metadata row and writes an audit record. All photo mutation actions use this same row lock. Under ReadCommitted, each statement after acquiring the lock observes the preceding committed photo changes for that animal. Transaction failure leaves the audit and photo-reference mutation atomic.

After a successful replacement/removal commit, cleanup verifies that each stored Cloudinary ID embeds the authorized farm and animal IDs. It then performs an existence-only lookup by that opaque ID and does not delete the asset if any `AnimalPhoto` row still references it. The lookup returns no other farm record data. Failed cleanup is recorded as `ANIMAL_PHOTO_CLEANUP_PENDING`; unsafe or still-referenced assets are recorded as `ANIMAL_PHOTO_CLEANUP_SKIPPED`. If the audit write itself fails, the server logs only the farm ID, animal ID, opaque Cloudinary public ID and reason—never a signed URL or credential—and the action reports that tracking could not be persisted. OPERATORs have `animals.read` and can view photos, but do not have `animals.edit`, so direct upload/removal action calls are denied.

The existing schema has no partial unique index for primary photos. The application serializes changes by locking the authorized animal row in a ReadCommitted transaction and removes all current primary rows before creating one. No migration is introduced. Existing non-primary photos are retained. Legacy photos without the authenticated same-origin path are not served through a public fallback. A legacy primary row with a null `publicId` can be removed/replaced in PostgreSQL and is reported as such, but its remote asset cannot be located or cleaned automatically; the photo row ID is retained in the farm audit record for investigation. Replacement audit details explicitly separate `unidentifiedLegacyPhotoIds` from `previousPublicIds`.

Cleanup-pending audit records contain the opaque asset ID needed for a manual retry. Before retrying deletion, verify that the ID matches its recorded farm/animal path and that no `AnimalPhoto` row references it. If a pending audit write fails, the server log preserves the opaque ID and context for investigation, but there is no automated retry queue or cleanup UI. Logs and audit records never contain signed delivery URLs or Cloudinary credentials.

## Local foundation tests

Run `npm run test:animal-photos`. The tests generate synthetic in-memory images and mock Cloudinary, authorization, Prisma and `fetch`. They make no network uploads and do not connect to or write to a database.
