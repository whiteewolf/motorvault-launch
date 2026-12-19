# MotorVault 3.2.1 – Railway build fix

The original build used Node.js 24 and failed building better-sqlite3 because Python was absent.

This project uses a Dockerfile with Node.js 22, Python 3, make, and g++. It runs `npm install --omit=dev` because the repository does not include a package-lock.json.

## Deployment

1. Commit the CONTENTS of this folder at the repository root (package.json and Dockerfile should be visible at top level).
2. In Railway, set the Root Directory to / or blank, if there is no subfolder.
3. Set builder to Dockerfile (project config does this by default). Remove any old custom build command such as npm ci.
4. Keep your existing volume mounted at /app/data and DATA_DIR=/app/data. Do not delete the volume or database.
5. Deploy. The resulting build should show Dockerfile build stages, not Railpack npm ci.

If Railway is still running Railpack, verify that it is deploying the latest GitHub commit and that the Root Directory contains Dockerfile and railway.json.
