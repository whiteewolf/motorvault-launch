# MotorVault 3.0 — Ultimate Daily Garage Edition

A compatible additive upgrade for MotorVault 2.0.2 with Node.js >=20, Express and SQLite.

## Quick launch — localhost (Windows PowerShell)

```powershell
npm install
$env:SETUP_KEY="choose-your-own-long-secret"
npm start
```

Open http://localhost:3000. You only need SETUP_KEY to create the very first administrator account. For an existing installation, keep the same SQLite database and log in normally.

## Railway

Deploy the full folder through your GitHub repo. Set `NODE_ENV=production` and `DATA_DIR=/app/data`; mount a persistent Railway Volume at `/app/data`. Keep your existing production `SETUP_KEY` as originally configured. Map your domain through Railway Custom Domain and Cloudflare. Do NOT expose the SETUP_KEY, database, or volume publicly.

**Before upgrading** make a complete copy of the `DATA_DIR` volume, including `motorvault.sqlite`, any WAL/SHM files and uploaded `media` files. Stop the app or use a consistent SQLite backup method for a live database. Replacing the project files preserves existing data in the persistent volume; MotorVault automatically creates the new tables without deleting old ones. Do not copy the empty `data/` directory on top of a production volume. Use npm install / deployment as usual.

## What is new

All 12 daily driver modules are available in the left-side MotorVault 3.0 navigation:

- Vehicle Health Score (heuristic, **not** mechanical diagnostics)
- Car Mood / Status (per-vehicle, editable via Vehicle Health & Status)
- Maintenance Countdown (based on recorded service intervals)
- Fuel Price History and Fuel Intelligence Pro (€/L and a **rough** next-fill estimate using historical mileage differences)
- Garage Wall with the previously uploaded vehicle cover photos
- Personal Notes
- Repair Priorities (urgent / soon / later / done)
- Parts Wishlist
- Daily Garage Digest
- Vehicle Milestones / Since Day One (requires the purchase date in Vehicle Specs)
- Garage Calendar (month navigation, manual events, historical activities)
- Personal Driving Insights

Additional modules:

- **Live Drive Journal** — manual start and stop with odometer readings, start and destination, notes; no GPS collection and no automatic route logging. The garage vehicle mileage updates to the higher stopped reading.
- **Admin HQ feature flag** — on / disabled (greyed out) / hidden for Drive Journal. The backend refuses starting/stopping drives unless enabled. Only an authenticated administrator can change the flag.
- **Garage Live Board** — latest records and status for all your cars.
- **Focus Garage Mode** — fullscreen vehicle overview with available photo and a live clock.
- **Theme Engine 2.0** — Cosmic Blue, Midnight Purple, RS Performance Red, Emerald Matrix, Arctic White and AMOLED Black. All shell/panel/control backgrounds, borders, inputs, tables, sidebar and accents are themed, not only buttons. Theme preference is per user; applies across the app after sign in.
- **Personal Dashboard** — configure which module shortcuts appear on the home screen.
- **Full JSON Export** from the Theme Engine 2.0 screen; media file contents require a separate `DATA_DIR` backup.
- **Daily Car Check** — check oil, coolant, tyres, lights and unusual noises with structured status values.

Old 2.0.2 screens, APIs and auth still exist. An existing account retains its role and all existing cars.

## Admin / setup

The first account created with the SETUP_KEY is automatically role `admin`. To access Admin HQ, sign in with that account. At the top of the Admin HQ screen you will see `Feature Control Center`, where you can choose:

- `on` — Live Drive Journal is enabled.
- `disabled` — the button remains visible but greyed out.
- `hidden` — the button disappears for everybody and direct navigation is redirected.

The `APP LOCK / PIN` option is still near the top of the sidebar. A PIN is distinct from your account password and SETUP_KEY.

## Data considerations

All new diary, calendar and journey records are stored in their own SQLite tables (`mv3_*`) and restricted to the authenticated user's vehicle IDs. Admin feature flags are global. Dates and mileage are user supplied. Garage Health Score is a simple formula driven by service reminders and tracked open issues; it is not based on OBD/ECU readings. The forecast for a next fuel stop is not a real-time fuel-gauge reading. Cost per km from journal mileage is only indicative because accumulated expenses and logged journey distances may cover different periods.

The default app uses a 30-day server session unless the older server settings are changed. This does not replace APP LOCK or an actual server-authenticated session.

## Validation and limitations

All JS files passed `node --check`, archive integrity is verified and base + extension + v3 database CREATE TABLE SQL was checked in SQLite. Package installation / a full browser integration and Railway deployment test were **not** possible in this environment, so test the upgraded application with a local database copy before deploying it. The installer will download dependencies when run on your machine / Railway. Screenshots from the original suggestion are not embedded; the user-uploaded vehicle photos are loaded through existing protected media routes.

## v3.0.1 hotfix (19 December 2026)

Fixes `ReferenceError: mood is not defined` in `/api/v3/overview`. The vehicle mood is now read from the latest `mood` record; vehicles without one default to `ready`. No SQLite migration or data reset is required. To apply only the fix, replace `ultimate.js` in the project root and restart Node/Railway.


## MotorVault 3.1 – UI hotfix
- Възстановени layout grid-ове за календар, статистики и автомобилни карти.
- Fullscreen Focus Mode вече ограничава снимките и контролните панели във viewport.
- Добавен cache-busting към CSS/JS и `no-cache` за статичните assets, така че след deploy новите стилове да се виждат веднага.
- Поправени са конфликтни click events и изключен Drive Journal не се отваря от директния навигационен бутон.
- Старите данни и таблици не се мигрират или изтриват.
- При обновяване: запази DATA_DIR и съществуващата база, обнови файловете, рестартирай, натисни Ctrl+F5.


## MotorVault 3.2 — Admin Data Manager

Admin HQ → **Data Manager & Recovery**. Only admin accounts can access these endpoints, and they only operate on records owned by the currently logged-in admin. Filter by vehicle and module; delete an individual record after password + exact `ИЗТРИЙ` confirmation; restore from the recoverable trash. This supports fuel, services, expenses, vault records, budgets, photos/documents, v3 daily items, and drive journal trips. Vehicle objects, other users, sessions, and audit history are intentionally not deletable from this manager.

The trash holds record snapshots in the same SQLite database. Deleted photos/documents retain their binary files until restored. **A trash entry is not a backup against disk loss**: regularly back up the full SQLite DB and uploaded media in the Railway volume. If a vehicle has been deleted, restoration of its child records is blocked until it exists again. The vehicle's stored mileage does not automatically decrease when a historical mileage/fuel/trip record is removed.

Do not overwrite or delete your `/app/data` Railway persistent volume during deployment.
