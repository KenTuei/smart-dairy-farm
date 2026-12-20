# Bootstrap the first farm

The animal module runs in single-farm mode. It loads records only when exactly one active farm exists, and derives `farmId` on the server. The registration form is disabled when no active farm exists or when multiple active farms exist.

An administrator must bootstrap the first farm using the database connection configured for the project. The command creates the farm and the five standard dairy breeds (Friesian, Ayrshire, Jersey, Guernsey and Crossbreed) together in one transaction. It refuses to run if any farm already exists; it does not change or delete existing data. The creation transaction is serialized so repeated or concurrent bootstrap attempts cannot create a second farm or duplicate the initial catalogue.

From the project root, run:

```powershell
npm run farm:bootstrap -- --name "Your Farm Name" --slug "your-farm-name"
```

The command reads `DATABASE_URL` from `.env` when present or from the shell environment. Use a database account authorized to create farm records. The farm is created active and uses the schema defaults for country and timezone. No farm is created automatically by the web application. For an already-existing farm, an OWNER can use **Add missing standard breeds** on `/breeds`. This leaves existing catalogue rows, including inactive standard breeds and custom breeds, unchanged. An OWNER can reactivate an inactive breed individually from that page.

If a farm already exists but is inactive, activate it through a controlled administrative database operation. If more than one farm is active, deactivate the extra record before using `/animals`. Do not supply a `farmId` in browser form data; the server always derives it from the sole active farm.

## Security note

Animal and import web routes now require an active authenticated account and active membership in the sole active farm. Operations also check the member's role permission on the server. Continue to use this command only through a controlled administrative process; farm creation is not available in the public application.
