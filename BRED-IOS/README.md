# BRED mobile

The Expo / React Native mobile client lives separately from the desktop application in `BRED-IOS`.
It signs in to the same Supabase project as the PC app, so approved accounts share company data without
the PC needing to be online. Supabase Auth and the database's row-level security remain the authority
for identity, company scope, and permissions.

## Configure

1. Copy `.env.example` to `.env`.
2. Set `EXPO_PUBLIC_SUPABASE_URL` and the public anon/publishable key for the same project configured
   by the desktop app. Never put a Supabase service-role key or other server secret in this app.
3. Ensure the project's Supabase migrations and Edge Functions are deployed.

## Run

```powershell
npm install
npx expo start
```

Scan the QR code with Expo Go to run on a phone. An iOS simulator or signed iOS build requires macOS
with Xcode or a configured Expo cloud build. Android is supported by the same app.

The first mobile slice includes authentication, a mobile-first dashboard with one-tap receipt entry
and recent receipt details, receipt viewing and entry, suppliers, and projects. Other desktop modules
are not yet represented in the mobile client.
