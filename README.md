# Vanooo Team

The Node 24 app in `src/` is the sanitized Team24 codebase. The staff panel and authenticated Moves route share the same destinations. Public tracking excludes staff controls.

## Development

Use a separate branch and run `node --test navigation.test.mjs release.test.mjs` at the repository root. Check syntax with `node --check` for each changed script. Tests use temporary synthetic storage and require no secrets or external services. Never start a live integration for a test.

## Deployment

Treat every push to main as a production deployment. Review changes and tests before merging. Hostinger should build from the repository root using Node 24, Express, the build script and server.js. Keep the existing hosting variables and private storage. Never deploy src/ by itself.

The root launcher checks the existing Team SQLite file, makes a one-time full backup on migration and assembles the runtime in the protected Team data directory. Configuration and the four PDF assets stay on the server in its private subdirectory. The launcher rejects missing or invalid storage rather than creating an empty database. Never put rendered releases, secrets, database files or customer records in Git or CI artifacts.

After deployment, verify the current commit and completed build in the Team dashboard. Check the authenticated panel, Moves, the tabs and the latest backup status. Do not send messages or modify real bookings as a test. If startup fails, roll back code to the last known good version in the Team dashboard. The pre-migration manual Team24 build is backed up independently. Preserve the current database during any code rollback. Revert a faulty main commit before further releases.
