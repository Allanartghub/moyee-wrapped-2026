MOYEE WRAPPED 2026 — CLOUDFLARE BETA (2026-12-04)

This package adapts the supplied latest index(1).html to Cloudflare Workers + KV. No member data, credentials, Supabase SDK or database credentials are included. It keeps the story engine, qualitative community story, CSS, animations, image mappings and card generator. Public sales and subscriber aggregates are not included. The original browser-only CSV upload and email-only administrator bypass are disabled. The hosted admin interface is for member search; local image editing is not exposed.

BEFORE YOU START
1. Unpublish any existing GitHub Pages deployment containing the real CSV, restrict the old repository, and follow GitHub's sensitive-data history cleanup guidance. Deletion in a new commit is not enough. Notify Moyee's responsible privacy contact if it was exposed. Obtain approval for Cloudflare processing. The community campaign is publicly accessible in INTERNAL mode; use separate access control if embargoed.
2. Extract this ZIP into a new clean folder. Copy your full existing images/ folder into public/images/ (not the repository root). Do not copy CSVs, old secrets, old .git or old server/config into public. The full image folder was not provided with the latest HTML, so it is not included in this package. The individual supplied WebP and catalogue template are included.
3. Install Node.js 22+ and Python 3.9+. Open a terminal in this extracted project folder. Use python or py (Windows) / python3 (Mac/Linux). Put the original member CSV outside the repo, for example ../member_wrapped_PRIVATE.csv. Create ../testers.txt with approved actual ICC emails, one per line. Work emails not in the CSV will not match; use their actual ICC emails. If empty/no tester file, only the admin can test in INTERNAL mode.

SETUP
npm install
npm test
npx wrangler login

In Cloudflare dashboard > Storage & databases > KV, create a private namespace; copy its ID. Or run:
npx wrangler kv namespace create ICC_MEMBERS

Edit wrangler.jsonc, replacing REPLACE_WITH_KV_NAMESPACE_ID with the real namespace ID. Keep LAUNCH_MODE as INTERNAL. This package uses per-location Cloudflare rate-limiting bindings; they are approximate rather than global. Use unused namespace IDs for these rate-limit bindings within your account.

PREPARE PRIVATE DATA (RUN ONCE)
python scripts/prepare-members.py "../member_wrapped_PRIVATE.csv" "../wrapped-private" --testers "../testers.txt"

Use your actual input filename. Default campaign expiry is 2027-02-01 00:00 UTC; set --expiry with an ISO timestamp if Moyee approves a different end date. Output folder must not exist and must be outside this repo. The script refuses to overwrite a previous batch. Preserve it securely (do not regenerate casually, because codes and keys will change). It contains:
- icc_kv_import.json: private per-member data and keyed HMAC code verifiers, plus admin search index
- cloudflare_secrets.json: random signing and verifier secrets, admin credential verifier and expiry
- icc_campaign.csv: emails, first names, plaintext individual 128-bit random access codes, tester status
- admin_code.txt: separate administrator email and code
Never commit these files, send them in a team chat, or upload them to the static assets directory. Only upload the campaign CSV to the authorised mail platform if appropriate; restrict access and delete imported credential fields once no longer needed.

IMPORT AND DEPLOY
npx wrangler kv bulk put "../wrapped-private/icc_kv_import.json" --binding ICC_MEMBERS --remote
npx wrangler deploy --secrets-file "../wrapped-private/cloudflare_secrets.json"

Open the workers.dev address printed by Wrangler. Confirm /api/health returns ready:true (configuration only, not a proof of KV connectivity). Test the actual admin login using admin_code.txt. Send individual tester codes privately; use their matching ICC emails. Check their records against source CSV. KV updates may take time to propagate. Cloudflare account may require setting a workers.dev subdomain. No credit card or custom domain should be necessary for the Workers Free tier, subject to account requirements.

RELEASE TESTS (REQUIRED)
- Test two approved members with actual different records. Correct email/code works; swapped code fails. Try an unapproved member in INTERNAL mode (should fail).
- Admin email without correct admin code fails. Admin can search and select members. Ordinary member cannot POST /api/admin/members or GET /api/admin/members/<id> (403). Unauthenticated /api/me is 401. Invalid/expired credentials fail. Private responses are no-store.
- Direct CSV and private JSON paths return 404 on the hosted site. Check old GitHub URLs and history separately.
- Logout removes session cookie and clears rendered private state. Signed cookies expire after 30 minutes; logout clears the browser cookie but does not individually revoke a stolen copy until expiry. Rotating SESSION_SECRET revokes all sessions. Revocation via KV is eventually consistent. Never use a shared access code.
- Verify all product/background images, chapter navigation, mobile and desktop, downloadable card, qualitative community story and published impact claims. Confirm geography and impact wording with Moyee before sending.
- Test campaign email merge fields using two real authorised addresses. Ensure personalised codes do not appear in tracking URLs or public fields.

GO LIVE ONLY AFTER SIGN-OFF
Change LAUNCH_MODE in wrangler.jsonc from INTERNAL to LIVE. Redeploy:
npx wrangler deploy
This enables all eligible CSV records without generating new codes. Test two actual ordinary members again and send the campaign. To stop personalised access, set LAUNCH_MODE to CLOSED and redeploy. The public community story remains accessible. Link from Shopify to the workers.dev URL; no native Shopify login is included.

GITHUB (OPTIONAL AFTER FIRST DEPLOY)
Create a clean private repository for the sanitised package and images; no need to delay first deployment by setting up GitHub automation. Commit only source/public assets and package-lock.json generated by npm install. Use Cloudflare Workers Builds to connect this clean repository later. Do not reconnect or publish the old repository until the data-history issue has been resolved. Disable preview URLs/deployments with live bindings. Ensure future GitHub deploys preserve the intended launch mode and secrets.

VALIDATION PERFORMED HERE
- JS syntax checks passed for Worker and frontend; seven Node tests passed with mocked KV/rate-limit/assets bindings; mobile browser smoke test passed with mocked API and no images.
- Data preparation successfully read the supplied CSV in a temporary directory, then deleted generated outputs. No real data or codes in ZIP.
- Not tested against actual Cloudflare bindings, quota, network, full image assets or campaign mail platform. No security audit or production sign-off. Verify all real hosted release tests above before sending. Worker Free has a 10 ms CPU budget; watch actual Cloudflare errors and CPU usage. Native Cloudflare rate limiting is approximate and per location. No central server-side per-session revocation; short signed sessions and credential-version checks are used. Existing figures are not independently validated by this code migration.
