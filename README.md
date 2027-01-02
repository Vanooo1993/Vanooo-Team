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

## Customer conversations in Chats

**Reviews → Customer inbox** shows the channel on every card. It starts with **Action needed**. Select a channel to see its recent conversations, including reviewed and outgoing entries. Choose **All** in the status filter to see every channel together. **Open chat** goes to the exact thread. The same phone number can appear separately under WhatsApp, SMS, phone calls and WhatsApp calls. Existing call reviews remain in **Phone enquiries**. A referral mentioned in a WhatsApp message does not change the channel badge.

**Mark reviewed** clears that incoming entry for the team without contacting the customer. A new incoming event brings the thread back to **Action needed**. WhatsApp review and booking decisions still use their original controls. Only the owner can open **Set up channels**. **Channel activity** distinguishes recent incoming messages from existing history. A source that needs setup cannot forward new enquiries until it is connected.

Open **Chats → Customer conversations** to search by name, number, email address, message or channel. Choose a conversation for its history. Each entry shows the source, direction and UK time. Team app identifies an accepted WhatsApp submission, which can include an automated reply or an approved staff message. Outgoing records a provider-reported reply. Neither means delivery was confirmed.

This view is read-only for named staff with normal review access. AI Test access and public tracking cannot read it. The existing WhatsApp controls, approvals, opt-outs and booking rules still apply. Capture works while replies are off, paused or taken over. It does not process a new channel with AI, send anything, place calls or reopen reply windows.

**Channel activity** shows the latest received event within seven days. A configured input does not prove that the provider is forwarding events. Only received events and still-retained customer histories can be shown. Older WhatsApp contacts remain in the reply controls. Attachments appear as descriptions. Use the source for original files, redacted details and anything outside the retained window.

### Connecting sources after approval

Sign in as the verified owner and open **Chats → Set up channels**. Choose a channel for instructions. Use **Refresh status** after setup, then look in **Channel activity** after the next real enquiry. Changing connections never changes AI settings. The readers are separate from Team and never start on deployment. Starting a reader can share up to seven days of existing activity with named staff.

For Messenger and Instagram, enter the numeric business account IDs directly in Team. For Gmail, Nextdoor, SMS and the phone log, select **Create pairing code** in each channel. Paste the code into its private reader within 30 minutes. Each code works once, for one channel. The reader exchanges it for a separate private signing key. Never send a code or key to anyone or put it in Git or CI. **Disconnect** stops ingestion for that reader and allows pairing again. Removing the reader or stopping it on its device also stops future imports.

Existing server-managed values take precedence. The following settings are alternatives for private server configuration. Leave them unset when using in-app pairing.

| Channel | What must reach Team |
| --- | --- |
| WhatsApp | Use the existing signed Meta `/webhook` for the configured business account and line. Subscribe to incoming messages and available message echoes for manual replies. |
| WhatsApp Calls | Forward call events to the same webhook. Chat keeps call status and available duration. It never answers or records a call. |
| Facebook Messenger | Set `CHAT_MESSENGER_ID` to the approved Facebook Page ID. Subscribe the Page to direct messages and available echoes on the same Meta app. |
| Instagram | Set `CHAT_INSTAGRAM_ID` to the approved Instagram account ID. Forward direct messages and available echoes through the same Meta app. |
| Email | Use `CHAT_EMAIL_SECRET` with the Gmail reader below. |
| Nextdoor | Use `CHAT_NEXTDOOR_SECRET` with Nextdoor email notifications or an authorised direct feed. |
| SMS | Use `CHAT_SMS_SECRET` with the business handset reader below. |
| Phone Calls | Retained Groundwire, iPhone and imported call reviews already appear. Use `CHAT_PHONE_SECRET` for the optional Android call log, including missed calls. |

Meta deliveries use the existing signature, challenge and account checks. A separate Meta app needs its own authorised connection. Direct messages from different channels and customer IDs stay separate. Recording imports and call log entries have independent IDs and can both appear for the same call.

### If Messenger or Instagram is missing

1. Check each channel separately in **Reviews → All channels**. Choosing a specific channel includes reviewed and outgoing threads. **Channel activity** shows the latest incoming time from the last seven days. A staff browser can read conversations but cannot inspect connection settings.
2. The verified owner can open [Messenger setup](https://pristine-blueviolet-manatee-98.hostingersite.com/control/?setup=messenger#chats) or [Instagram setup](https://pristine-blueviolet-manatee-98.hostingersite.com/control/?setup=instagram#chats) on the Team site. Use **Continue with WhatsApp** with the registered owner number. Save the correct numeric Page or Instagram professional account ID in the matching channel.
3. Use the same Meta app as the existing WhatsApp connection. Leave any working shared `/webhook` in place. For a new **Page** or **Instagram** callback, use **Copy callback URL** and **Create verify token** in the corresponding channel. In Meta, paste the URL and token and verify within ten minutes. Each token works once on its own path. It cannot authorise delivery. Keep it private.
4. For Messenger, enable `messages` and available echoes on the app and on the [Page subscription](https://developers.facebook.com/docs/graph-api/reference/page/subscribed_apps/). For Instagram, select `messages` under Instagram in the app dashboard and allow messages from the connected professional account. Check that the app has permission to receive messages from the public.
5. Choose **Refresh status**. The [callback check](https://developers.facebook.com/docs/graph-api/webhooks/getting-started) confirms the URL only. The owner also sees the last signed delivery result on this server for up to one day, cleared by a restart. A different account can mean another Page shares the app. Check the saved ID before changing settings. Only **Last incoming** confirms recent receipt. Earlier messages that never reached Team are not pulled in by refreshing the page.

To roll back, restore any previous social callback URLs in Meta before reverting the release. Leave WhatsApp and the private settings in place. The previous version ignores the additional callback status.

### Gmail and Nextdoor

1. Select **Get Gmail reader** and **Copy script** in Team. Save [the reader](src/enquiry-mail.gs) in one private standalone Apps Script project for the customer mailbox. In Project Settings → Script Properties, set `TEAM_MAILBOXES` to the comma-separated business addresses and aliases.
2. For a customer-only mailbox, set `TEAM_CUSTOMER_INBOX` to `yes`. This includes received and sent mail, even archived mail. For mixed mailboxes leave this unset. Apply customer-only Gmail filters with the labels `Vanooo-Customers` and `Vanooo-Nextdoor`. Keep personal, staff and account mail out of the selected threads.
3. Turn on customer message email notifications in Nextdoor. Set `TEAM_NEXTDOOR_SENDERS` to the exact verified notification sender addresses, separated by commas.
4. Save the Gmail and Nextdoor pairing codes as `TEAM_EMAIL_PAIR` and `TEAM_NEXTDOOR_PAIR` respectively. Only add the codes for the channels you want to connect. For a server-managed reader, set the matching feed secrets in Script Properties instead.
5. Run `startCustomerMail` and authorise the reader. It exchanges the codes, reads eligible threads and creates a five-minute trigger. It does not change read status or send mail. Run `stopCustomerMail` to remove the trigger. If disconnecting only one channel, also remove the corresponding signing key from Script Properties.

Nextdoor notification text may be a preview. Its Gmail thread is used as a conversation, with a display name when the notice explicitly supplies one. The reader cannot identify a customer from a generic sender address or see app-only messages. For those, an approved source must supply the direct event and stable customer and thread IDs via the signed input below. Install the current Gmail reader and phone reader to use the latest name and device format support. Leave existing private settings in place.

### Google Messages and call log

The optional [handset reader](src/phone-reader.js) is for a dedicated Android business phone only. It reads the device SMS inbox and sent folder, plus the device call log if enabled. It cannot access RCS-only chats, MMS content, other devices, calls absent from the log or messaging apps' private history. It does not import recordings or contact names. Do not use it on a shared personal device or mixed personal SIMs.

1. On the business phone use Node 24 in Termux with Termux:API and the corresponding SMS or call log read access. Use **Download phone reader** in Team. Copy the standalone download into the Termux home directory as `team-phone.mjs`.
2. Run `node team-phone.mjs --pair sms`, confirm the phone is dedicated to Vanooo and paste the SMS pairing code when prompted. Repeat with `node team-phone.mjs --pair phone` for the call log. The reader stores its credentials in a private file in the Termux home directory. For a server-managed installation use `TEAM_BUSINESS_DEVICE=dedicated` and the enabled feed secrets in a private process environment instead.
3. Run `node team-phone.mjs` as a persistent process. It polls once per minute while running. Restart the process after changing the configuration. Android permissions and background restrictions can interrupt collection. A restart rereads recent logs with stable IDs. If the phone cannot supply these logs, use an authorised provider feed.

### Signed input for an authorised business reader

Send one UTF-8 JSON event per HTTPS POST to `/enquiries/email`, `/enquiries/nextdoor`, `/enquiries/sms` or `/enquiries/phone`. The matching channel secret signs the string formed by joining the current epoch milliseconds, exact path and unchanged request body with a newline between each. Supply the timestamp in `X-Team-Time` and the lowercase hex HMAC-SHA256 in `X-Team-Signature`. The timestamp must be within five minutes. Set `CHAT_<CHANNEL>_SOURCE` privately to identify a replacement source.

Include a stable provider `id`, original epoch milliseconds `at`, `customer`, and `direction` of `in` or `out`. Supply `text` for messages. Use `status` and optional `duration` in seconds for phone calls. Optional fields are `thread`, `name` and `subject`. Use international numbers with a leading plus, or null for a withheld phone caller. Use the same customer and thread for both directions. HTTP 204 acknowledges processing, including duplicates and excluded numbers. Retry temporary failures with the same event ID and a fresh signature. Never log request or response bodies.

For rollback, stop the readers, remove the new subscriptions and optional feed settings, and revert the code through the existing release process. Keep the existing WhatsApp subscription and private data intact. Earlier releases ignore the encrypted history and source settings files and their presence markers in the existing settings table. There is no schema migration.

## Incoming customer WhatsApp

The owner can enable or stop incoming customer replies in Chats. The initial state is off. Enabling does not contact old conversations or override individual pauses. The global stop also applies. Take over a conversation from Reviews before handling it manually. Release to AI affects the next incoming message. Keep an opt-out paused.

Reviews shows current customer conversations separately from private test drafts. Read the original chat before approving. The customer confirms the move summary. The owner checks the price, access, route, crew, both PDF copies and their Notion captions. Only the authenticated original sender can receive them. A change to a draft invalidates its preview. Use the displayed receipts before considering any manual resend.

Wait for the chosen option, then check crew availability and the proposed window before Confirm booking. That starts billing details collection. It does not reserve a van. Verify deposit is for staff who have checked the exact full deposit in the payment record. A payment claim or screenshot does not count. Check the resulting confirmation, signature and Google status. If an external step fails, reconcile it in Moves before trying again. Never duplicate the booking.

The inbox stores recent messages and working quotes encrypted in the private Team data directory for up to seven days after last contact. Confirmed jobs use the normal Team records. Keep customer data and private assets out of this repository. Follow-up alerts do not send reminders. Check all linked chats, customer preferences and the WhatsApp reply window first.

For rollback, stop incoming replies in Chats, retain private storage and revert the release through the tested Team workflow. Reconcile pending messages, invoices and bookings individually. Never roll back production data to undo a code change.

## Photo and video estimates

With customer replies enabled, open Reviews and expand **Check estimated inventory** on an incoming enquiry. Check the counts, larger dimensions, access, weight and items out of sight with the customer. AI Test and WhatsApp use sampled frames and transcribe audible video up to two minutes. Speech, recent voice notes and captions can specify items out of view or items to leave. Check the provisional list with the customer. For unclear sound, ask for a separate voice note. Silent clips use images alone. WhatsApp accepts clips up to 16 MB. AI Test shows recognised speech in the test conversation. The model identifies items and possible counts. The calculator catalogue supplies each item's volume. If quantities vary, plan space for the higher estimate. Copying to the calculator replaces its current entries after confirmation and starts with the lower counts. Review before pricing.

Allow 7 m³ per Transit trip and 20 m³ per Luton trip. Treat the candidate as a starting point. Review larger loads, unlisted items, specialist handling or conflicting views with the team. A manual two-trip plan needs the journey back to the collection point. A booking still needs availability approval and payment verification.

Ask for small batches of up to six files, including at most two clips, totalling at most 24 MB. Photos can be JPEG or PNG up to 5 MB each. Send MP4 or compatible 3GPP clips of up to 16 MB and two minutes each. Activity shows whether the decoder is installed. For unreadable files, request a clearer view or a list. Never treat a photo of a receipt as payment verification.

If the same sender starts a different move before a quotation exists, take over the chat. The owner can use **Start separate enquiry** on a held visual estimate. The previous estimate stays separate for review. Check the chat and release only when ready for a fresh message. Ask for the new move details again if needed.

## AI Test chats

All approved AI Test staff can review saved conversations, including messages, replies, transcripts and estimated inventories. Use sample details only. Choose a name and date in **AI Test chats**. Each session keeps its own current test. **New chat** starts a fresh one and keeps the previous chat available for reading. Only the original author can select **Delete chat** and confirm removal for everyone. Signing out and restarting leave the archive intact. Only the most recent 18 exchanges go into the AI context.

The separate private ai-test.sqlite file stores encrypted chat contents. Keep it with the same private storage and application secret across deployments. There is no automatic expiry. New voice recordings, photos and videos are encrypted with the chat. Expand an attachment to play, view or save it. Original files may contain location metadata. Only share authorised test material. Earlier messages have no recoverable originals. Deleting a chat removes all its originals for everyone. Files previously saved on a device remain there. Abandoned upload fragments are purged after an hour. PDF previews and Reviews remain separate. An older release ignores the archive on rollback.

## Staff test diagnostics

In Chats, look for the staff test entry. The status shows the most recent test observed by this process within 24 hours. Restarting clears it. Accepted and sent do not confirm delivery. Check pauses and any Meta error code. A missing status cannot establish why a message did not arrive.

WhatsApp Business Platform cannot deliver to +963 numbers. Team accepts a valid +963 international sender on the same inbound customer route as other countries if Meta forwards the message. Reviews identifies a provider-reported 130497 country restriction and holds the conversation for staff instead of treating the reply as delivered. Local validation cannot lift Meta restrictions; use an authorised alternative contact channel when WhatsApp is unavailable. AI replies match the latest meaningful customer message rather than the number prefix; short confirmations preserve the conversation language. Automatic customer text is localized when needed, with literal quote values, postcodes and confirmation commands preserved. Staff-approved documents and captions remain unchanged. Staff can use AI Test and other staff features in Team without WhatsApp. On the sign-in screen, choose **Staff sign-in**, enter the registered number with country code and tap **Request staff sign-in**. Stay on that page. The signed-in owner can tap the request banner or open **Team → Approve staff sign-in**, select the name, call the member on their previously known number and enter the eight digits read directly from their screen within five minutes. Never approve an unsolicited request. If the owner’s browser is not recognised, the verified owner can independently verify the employee and type AI LINK STAFF +country-number CODE from their personal WhatsApp into the company WhatsApp chat; the same request is approved once. This supports current eight-digit codes and earlier sixteen-character codes. Staff, shared devices and forwarded commands cannot approve. Both ordinary owner sign-in and explicit owner sign-in are checked against the owner account binding. Global restart permissions remain separate. The paired device receives the same normal staff permissions and trusted session lifetime as WhatsApp pairing; owner rights cannot be granted this way. The request also accepts a number starting with 00963 or 963. Existing test-only access remains available under **Can’t use WhatsApp? Request AI Test access**. The owner must independently verify the person before approving the displayed code. The test-only option grants test access for 24 hours. Do not share approval codes or use real customer data in tests.

