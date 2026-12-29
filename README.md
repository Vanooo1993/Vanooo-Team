# Vanooo Team

The Node 24 app in `src/` is the sanitized Team24 codebase. The staff panel and authenticated Moves route share the same destinations. Public tracking excludes staff controls.

## Development

Use a separate branch and run `node --test navigation.test.mjs release.test.mjs` at the repository root. Check syntax with `node --check` for each changed script. Tests use temporary synthetic storage and require no secrets or external services. Never start a live integration for a test.

## Deployment

Treat every push to main as a production deployment. Review changes and tests before merging. Hostinger should build from the repository root using Node 24, Express, the build script and server.js. Keep the existing hosting variables and private storage. Never deploy src/ by itself.

The root launcher checks the existing Team SQLite file, makes a one-time full backup on migration and assembles the runtime in the protected Team data directory. Configuration and the four PDF assets stay on the server in its private subdirectory. The launcher rejects missing or invalid storage rather than creating an empty database. Never put rendered releases, secrets, database files or customer records in Git or CI artifacts.

After deployment, verify the current commit and completed build in the Team dashboard. Check the authenticated panel, Moves, the tabs and the latest backup status. Do not send messages or modify real bookings as a test. If startup fails, roll back code to the last known good version in the Team dashboard. The pre-migration manual Team24 build is backed up independently. Preserve the current database during any code rollback. Revert a faulty main commit before further releases.

## Operations after the Git cutover

Hostinger first deployed main at commit aca6110a on 26 December 2026. The dashboard showed automatic deployment enabled. The first Git release matched all 49 Team24 runtime files and retained the existing settings. Its release folder name is derived from the assembled app contents, so a documentation-only merge should reuse the same runtime.

For a release check, match the short main commit ID to the current completed build on the Team dashboard. Confirm that the build ran the tests, then reload the signed-in Moves page and verify the tabs and backup status. A successful build alone does not confirm that the server started. Check runtime logs privately on failure. Keep the protected pre-switch database copy separate from rotating snapshots. Do not restore it for an application code issue, as it predates newer business activity.

## Remote delivery

A ready, owner-authored pull request from a branch starting with codex/ship- in this repository is a release request. Use a draft or another branch name for review only. The Team delivery workflow tests the merge candidate on Node 24. A separate job without a checkout verifies the owner, branch, unchanged head and main, then squash-merges. No long-lived GitHub or Hostinger credentials are required. A failed test stops this path before merge. Direct pushes and manual merges are separate from this automation.

The live job polls the Team HTTPS site for the sanitized source fingerprint and checks the sign-in boundary, public tracking isolation and web app manifest. The running server returns only that fingerprint when the Team gate, protected snapshots and staff template are ready. Neither a production login nor a business transaction is used. Live failure is reported after merge and does not restore data or automatically revert a release. Inspect the workflow and Hostinger before choosing a code rollback.

## Incoming customer WhatsApp

The owner can enable or stop incoming customer replies in Chats. The initial state is off. Enabling does not contact old conversations or override individual pauses. The global stop also applies. Take over a conversation from Reviews before handling it manually. Release to AI affects the next incoming message. Keep an opt-out paused.

Reviews shows current customer conversations separately from private test drafts. Read the original chat before approving. The customer confirms the move summary. The owner checks the price, access, route, crew, both PDF copies and their Notion captions. Only the authenticated original sender can receive them. A change to a draft invalidates its preview. Use the displayed receipts before considering any manual resend.

Wait for the chosen option, then check crew availability and the proposed window before Confirm booking. That starts billing details collection. It does not reserve a van. Verify deposit is for staff who have checked the exact full deposit in the payment record. A payment claim or screenshot does not count. Check the resulting confirmation, signature and Google status. If an external step fails, reconcile it in Moves before trying again. Never duplicate the booking.

The inbox stores recent messages and working quotes encrypted in the private Team data directory for up to seven days after last contact. Confirmed jobs use the normal Team records. Keep customer data and private assets out of this repository. Follow-up alerts do not send reminders. Check all linked chats, customer preferences and the WhatsApp reply window first.

For rollback, stop incoming replies in Chats, retain private storage and revert the release through the tested Team workflow. Reconcile pending messages, invoices and bookings individually. Never roll back production data to undo a code change.
