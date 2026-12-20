# Gift of Unity – WCU Media Team

A React + Vite + Supabase starter application for the Wachemo University Evangelical Students Union Media Team.

## Included in this ZIP

- React/Vite application
- Sign in and member registration
- New accounts default to `pending` approval (created by the Supabase auth trigger)
- Member dashboard and event listing
- Approved members can join events while registration is open
- Admin can create and edit events, update event status, and archive events as cancelled without deleting participant or assignment history
- Admin can edit announcements and approved member details, or deactivate members without deleting their history
- Persistent light/dark theme preference
- Supabase SQL schema and initial Row Level Security policies
- Responsive styling

## Requirements

- Node.js LTS (includes npm)
- A Supabase project

## 1. Install dependencies

Open CMD in this folder:

```cmd
npm install
```

## 2. Configure Supabase

1. In Supabase, open Project Settings → API Keys.
2. Copy the Project URL and Publishable key.
3. Copy `.env.example` to a new file named `.env` in the project root.
4. Put your real values in `.env`:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT_ID.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
```

Do not put a Supabase secret/service-role key in this file. Never commit `.env` to Git.

The publishable key is intended to be visible in browser builds; it cannot be made secret in a frontend app. Keep database access protected with Row Level Security, and never expose the Supabase secret/service-role key. When deploying, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in the hosting provider's build environment because `.env` is intentionally excluded from Git.

## 3. Set up the database

If you have NOT already created the tables, open Supabase SQL Editor and run `supabase/schema.sql`.

If you already created the tables, run these files in Supabase SQL Editor, in order:

1. `supabase/migrations/20261219_username_only_profiles.sql`
2. `supabase/migrations/20261219_event_assignments.sql`
3. `supabase/migrations/20261219_communications.sql`
4. `supabase/migrations/20261219_approved_member_assignments.sql`
5. `supabase/migrations/20261220_admin_announcement_controls.sql`
6. `supabase/migrations/20261220_repair_partial_assignments.sql`

The first migration copies usernames from existing account metadata, adds a unique username index, and removes the profile email column. Existing accounts without username metadata need a username set manually. The second migration adds secure participant counts, assignment generation, recipient lookup, and an admin-only view of giver/recipient pairs. The third migration adds member messages with replies and an in-app announcement feed.

For an existing project, run `20261220_admin_announcement_controls.sql` to grant approved admins permission to edit and delete announcements. Deploying the frontend does not apply this database migration.

The `profiles` table stores `full_name` and `username` for the pending-member dashboard. Supabase Auth still requires an internal email-shaped login identifier; the app generates it from the username, never asks the user for an email, and does not store it in `profiles`.

The approved-member assignment migration filters out pending and deactivated members when counting participants, generating assignments, and showing recipients. If an event already has assignments that include a deactivated member, refresh the admin dashboard and choose **Regenerate Assignments**; confirm to replace the old pairings with a draw for approved members only.

The partial-assignment repair migration replaces incomplete or outdated assignments with a complete draw for approved participants when an admin confirms regeneration. Complete valid assignments are left unchanged.

To confirm the repair migration is active in the Supabase project connected to Vercel, run:

```sql
select pg_get_functiondef(
  'public.generate_event_assignments(uuid)'::regprocedure
) not like '%Some assignments already exist. Contact the administrator before retrying.%'
as repair_migration_active;
```

The result should be `true`. If it is `false`, run `20261220_repair_partial_assignments.sql` in that project.

The `events` table expects an optional `event_date date` column. Add it if missing:

```sql
alter table public.events add column if not exists event_date date;
```

The SQL enables RLS. It intentionally does not grant ordinary users permission to write assignment rows.

## 4. Deploy the admin member editor

Editing a member username must update both `profiles.username` and the member's Supabase Auth email-shaped login identifier. The app therefore uses the secured `admin-update-member` Edge Function; do not put a service-role key in the browser or a `VITE_` environment variable.

Install and authenticate the Supabase CLI, then link this folder to your project and deploy the function:

```cmd
supabase login
supabase link --project-ref YOUR_PROJECT_ID
supabase functions deploy admin-update-member
```

The function verifies the signed-in user is an approved admin, then uses Supabase's server-side `SUPABASE_SERVICE_ROLE_KEY` to keep the profile and Auth username in sync. Deactivating a member changes their approval status to `rejected`; it does not delete their profile, messages, or event history.

## 5. Create the first administrator

1. In Supabase, open Authentication → Providers → Email and disable email confirmation. This app signs users in with usernames and passwords; it maps usernames to non-deliverable `@example.com` identifiers, so confirmation emails cannot be received. If signup reports an email rate limit, wait for Supabase’s limit to reset before retrying.
2. Register your own account through the app. Existing administrators can still sign in using their original email and password; the sign-in form accepts either a username or an email address.
3. In Supabase SQL Editor, run this using the username you registered:

```sql
update public.profiles
set role = 'admin', approval_status = 'approved'
where username = 'YOUR_USERNAME';
```

Do not let users choose their own role in the registration form. Admins can approve and manage member accounts from the dashboard.

## 6. Run locally

```cmd
npm run dev
```

Open the localhost URL shown by Vite, normally `http://localhost:5173`.

For a production build:

```cmd
npm run build
```

For Vercel, the included `vercel.json` installs development dependencies during the build so the Vite CLI is available, runs `npm run build`, and publishes `dist`. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in Vercel's project environment variables for the Production environment, then redeploy.

## Important current scope

This starter supports authentication, approval gating, event creation/editing/archiving, event joining, secure gift-assignment generation, member-to-admin messages with replies, an in-app announcement feed, dark mode, and admin controls for announcements and approved members. Archiving marks an event cancelled and preserves its history. Admins close registration and generate assignments; members can then view only their own recipient. The full giver/recipient list is restricted to approved administrators. Do not insert assignment records from the browser. Browser push notifications, one-time secret reveal, and audit-log writing still need dedicated work.

## Project structure

```text
GiftOfUnity/
├── .env.example
├── .gitignore
├── index.html
├── package.json
├── README.md
├── src/
│   ├── App.jsx
│   ├── main.jsx
│   ├── styles.css
│   ├── components/
│   │   ├── AdminMemberEditModal.jsx
│   │   ├── AuthScreen.jsx
│   │   ├── CommunicationCenter.jsx
│   │   ├── EventCard.jsx
│   │   └── StatusPill.jsx
│   ├── lib/
│   │   └── supabase.js
│   └── utils/
│       └── errors.js
└── supabase/
    ├── config.toml
    ├── functions/
    │   └── admin-update-member/
    │       └── index.ts
    ├── migrations/
    │   ├── 20261219_username_only_profiles.sql
    │   ├── 20261219_event_assignments.sql
    │   ├── 20261219_communications.sql
    │   ├── 20261219_approved_member_assignments.sql
    │   └── 20261220_admin_announcement_controls.sql
    └── schema.sql
```
