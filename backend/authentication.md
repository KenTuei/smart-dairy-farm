# Authentication foundation

This project uses NextAuth v4 Credentials with encrypted JWT sessions. Passwords are hashed and verified with Argon2id. The session cookie is HttpOnly, SameSite=Lax, and Secure in production. Session lifetime is eight hours. Every session check reloads the user and rejects inactive accounts, expired sessions, and tokens with an outdated `authVersion`.

## Required configuration

- `NEXTAUTH_SECRET`: generate a unique high-entropy secret for each environment. Do not commit it.
- `NEXTAUTH_URL`: the canonical application URL in deployed environments.
- `DATABASE_URL`: the intended PostgreSQL database.

## Login abuse protection

Login attempts are reserved atomically in PostgreSQL, shared across application instances. Each normalized account identity is limited to 5 attempts per 15-minute window; a threshold hit blocks further attempts for 15 minutes. When a trusted client address is configured, the network address is limited to 20 attempts per 15-minute window as well. Reservations count concurrent in-flight attempts, preventing parallel requests from bypassing the threshold. A successful login clears both corresponding buckets; failed and unknown/inactive account attempts retain their reservation and use the same generic failure response. Rate-limit keys are HMAC-SHA256 hashes using `NEXTAUTH_SECRET`; passwords, hashes, email addresses and raw network addresses are not written to the rate-limit table. Stale buckets are opportunistically removed after 24 hours.

Network-level limits are enabled only when `AUTH_TRUST_PROXY_IPS=true`. Set this only when the ingress proxy strips client-provided `X-Real-IP` and sets that header to the connecting client address. If that deployment guarantee is unavailable, leave the setting unset; account-level limits remain active. A database error in the rate limiter fails closed for login. The new login-attempt migration must be applied before login is enabled with this code; it is generated for review only and must not be applied automatically.

The additive `authVersion` migration must be reviewed and applied before deploying this code. It has not been applied by this implementation. Increment `users.authVersion` after a password change or other account security event to invalidate existing sessions.

## Provision the first owner

There is no public registration endpoint. Obtain the existing active JTUEI FARM UUID through the approved database administration process. Set the following environment variables through a secure shell or secret manager; never put the password in source control or command-line arguments:

- `OWNER_EMAIL`
- `OWNER_FULL_NAME`
- `OWNER_PASSWORD` (12–128 characters)
- `JTUEI_FARM_ID` (the active JTUEI FARM UUID)
- `DATABASE_URL`

Run from the project root:

```powershell
npm run auth:provision-owner
```

The command refuses an existing email, an existing active farm owner, or a farm that is not the active `JTUEI FARM`. It takes a PostgreSQL transaction-scoped advisory lock for the configured farm, locks that farm row, and repeats the farm, email and active-owner checks inside the transaction before creating the user and OWNER membership. Concurrent runs for the same farm therefore serialize. It does not update existing accounts and never prints the password or its hash. Use a database credential with only the permissions needed for these inserts.

## Farm access

Animal and import pages, queries, Server Actions, and template Route Handlers now require the signed-in user's active account, an active membership in the sole active farm, and the permission for the requested operation. Farm IDs, actor IDs, and roles are derived on the server. Role permissions are centralized in `backend/auth/authorization-policy.ts`.

The only farm roles are `OWNER` and `OPERATOR`. Owners have full farm access: animal registration and editing, operational record creation and editing, correction of submitted records, deletion, operator-account management, breed management and farm configuration. Operators can view farm records and create operational records, but cannot register cows, edit animal profiles or submitted records, correct or delete records, manage accounts or change configuration. These boundaries are enforced by the centralized server authorization policy. The OWNER-only operator management page and server actions are available at `/operators`; actions are farm-scoped, create OPERATOR memberships only, preserve account/membership history, and write audit events without credentials. Deactivation and password reset increment `authVersion` so existing sessions are invalidated. Owners cannot target their own account through these operator actions. Operational record deletion, correction, breed management, and farm configuration interfaces/actions are not implemented yet. Owner provisioning remains an explicit administrative command.

The role-reduction migration maps legacy memberships as follows, based on the former permissions:

| Legacy role | New role | Membership state and reason |
| --- | --- | --- |
| OWNER | OWNER | Preserves its current active/inactive state. This includes the already provisioned JTUEI FARM owner membership. |
| ADMIN | OPERATOR | Preserves its current active/inactive state. OPERATOR has a narrower permission set than ADMIN had. |
| MANAGER | OPERATOR | Preserves its current active/inactive state. OPERATOR has a narrower permission set than MANAGER had. |
| VETERINARIAN | OPERATOR | Deactivated pending owner review because veterinary-only write access must not become general operational write access. |
| WORKER | OPERATOR | Deactivated pending owner review because the former restricted operational scope is not precise enough to safely grant the broader OPERATOR role. |
| VIEWER | OPERATOR | Deactivated because the former role was read-only and must not gain operational write access. |

Every converted non-OWNER membership retains its membership row, user, farm relationship and prior active state in a `FARM_ROLE_MIGRATION` audit entry. The entry records the prior role and resulting active state, linked to the membership ID. Owners must review inactive converted memberships and explicitly reactivate only those appropriate for OPERATOR. The migration does not delete accounts or memberships. It has not been applied.

Authentication and membership checks do not replace deployment security controls; review the role policy and remaining security limits before enabling public access.
