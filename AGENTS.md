Work exclusively on Vanooo1993/Vanooo-Team. Do not access other apps. Use Node 24. Keep placeholders intact and private files, customer information, real credentials, actual PDFs and databases out of Git and CI. Use synthetic services and disposable data. Never send messages, start production integrations, submit live bookings, or enable GPS as a test. Preserve existing permissions and fail closed on missing storage.

## Delivery from a cloud chat

Start from current main. When the owner asks to implement and release a change, create a unique same-repository branch named codex/ship-<short-description>. Main deploys directly to production. Never push directly to main. For discussion, draft work, or an explicit request to hold deployment, use a different branch prefix or keep the pull request in draft.

Review the diff, check JavaScript syntax, run node --test *.test.mjs and npm run build with synthetic data. Verify rollback remains available and avoid schema or data migration without separate review. For a release, push the branch and open a ready pull request to main from the owner's connected GitHub account. The Team delivery workflow tests and automatically merges eligible changes. Never bypass a failing or skipped merge. If main moved, refresh the branch and retest.

Follow the Team delivery run on the pull request through the live job. Use GitHub Actions logs from this repository. Confirm the PR merged, the deployed revision and the live job succeeded, and report links. If the release check fails, report it and investigate before claiming success. Never log private responses. Hostinger credentials are not needed. Workflow changes require manual review.
