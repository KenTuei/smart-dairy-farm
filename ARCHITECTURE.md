# Project folder guide

Open the `smart-dairy-farm` folder in VS Code. The main application code is grouped by where it runs:

```text
frontend/   Screens and form components
backend/    Database queries, server actions, Prisma, and farm setup
app/        Next.js URL entry points; keep this at the project root
```

## Animal Management

```text
app/animals/                         URL entry points
frontend/animals/pages/              List, profile, edit, and not-found screens
frontend/animals/components/         Registration and edit form
backend/animals/actions.ts           Save and update animals
backend/animals/queries.ts           Load farm-scoped animal data
backend/animals/animal-registration-schema.ts
backend/animals/animal-form-state.ts
backend/db/prisma.ts                 Server-only database client
backend/farms/farm-context.ts        Finds the single active farm
backend/prisma/schema.prisma         Database models
backend/prisma/migrations/           Applied database changes
backend/scripts/bootstrap-farm.mjs  Controlled first-farm setup command
```

The normal flow is: URL in `app/` → screen in `frontend/` → read or save action in `backend/` → Prisma → PostgreSQL. The registration schema is in `backend/`; both the screen and server action use the same rules. Database models and migrations stay in `backend/prisma/`.

Start the development app with `npm run dev`. Check changes with `npx tsc --noEmit`, `npm run lint`, and `npm run build`. The first-farm command and its instructions are in `backend/farm-bootstrap.md`.
