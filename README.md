# Vanooo Team

The source in `src/` corresponds to the manual Team24 release with private values removed. The server uses Node 24, Express and SQLite. Staff navigation is in panel.html and moves-nav.html. The authenticated Moves handler adds operations and navigation. The public tracking route uses moves.html alone.

Run `node --test navigation.test.mjs` in Node 24 with no dependencies, secrets or external services. Use isolated branches for changes and review tests before merging to main.

## Release boundary

Do not deploy this checkout directly. Private configuration and four PDF assets are intentionally absent. Only a trusted release environment may run `node assemble.mjs /external/private /external/new-release`. The private directory contains team.json and the four original PDF files. The resulting directory is sensitive. Never commit it, attach it to a PR or upload it to a CI artifact store.

Production uses a manually uploaded ZIP at the release root with server.js as the entry file. Preserve the hosting environment and private storage. Roll back code through Hostinger deployment history to the last known good build. Never roll back the business database as part of a code rollback.
