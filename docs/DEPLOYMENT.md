# PAD Smart Access — deployment and go-live guide

Extract of `docs/REPORT.md` (§3 and §6). Times are Africa/Douala (WAT).

## 6. Deployment

### 6.1 Requirements
* Node.js 22+
* Managed PostgreSQL (Neon free tier works to start)
* An https domain

### 6.2 Environment variables (see `.env.example`)
| Variable | Purpose |
|---|---|
| `NODE_ENV=production` | Production behaviour (owner set-up needs the code; dev tools off) |
| `NITRO_PRESET` | `node-server` (Render, Railway, VPS) or `vercel` |
| `DATABASE_URL` | PostgreSQL connection; migrations run with `npm run db:migrate` (part of `npm run build`) |
| `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` | Session signing secret and the public site URL |
| `PAD_BOOTSTRAP_CODE` | One-time code to enrol the first owner; rotate or remove after enrolment |
| `PAD_DATA_KEY` | Encryption key for stored secrets. **Never change it without re-entering the Smobilpay keys** |
| `PAD_SIGNING_KEY` | Signs QR codes and card codes. **Keep it fixed**: changing it makes existing cards show as false |
| `SMOBILPAY_SANDBOX_URL`, `SMOBILPAY_LIVE_URL` | Smobilpay base URLs |
| `SMOBILPAY_SANDBOX_PUBLIC_TOKEN`/`_SECRET_KEY`, `SMOBILPAY_PUBLIC_TOKEN`/`SMOBILPAY_SECRET_KEY` | Optional; keys can be entered in admin instead |
| `SMOBILPAY_MTN_SERVICE_ID`, `SMOBILPAY_ORANGE_SERVICE_ID` | Cash-out service IDs (20053 / 30053) |
| `SMOBILPAY_CUSTOMER_EMAIL` | E-mail sent with each collection (required by the API) |
| `PAD_PUBLIC_URL` | Public https origin; enables the payment callback |

### 6.3 Build and start
```bash
npm ci
NITRO_PRESET=node-server npm run build      # builds and runs migrations (needs DATABASE_URL)
node .output/server/index.mjs                # listens on $PORT
```
* **Render / Railway:** use the build and start commands above, and put the variables in the service settings.
* **Vercel:** `NITRO_PRESET=vercel` (the default); `vercel.json` is included.

### 6.4 Deployment checklist
- [ ] Postgres created; `DATABASE_URL` set; backups/PITR on; restore tested once
- [ ] All secrets generated with `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` and stored in the host's secret settings (never in git)
- [ ] `NODE_ENV=production`, `BETTER_AUTH_URL` and `PAD_PUBLIC_URL` set to the real https origin
- [ ] Build passes; `npm test` is green; the server starts and `/` returns 200
- [ ] Owner signs up, enrols with `PAD_BOOTSTRAP_CODE` and confirms MFA; then the code is rotated or removed
- [ ] Staff accounts created by the owner (each person signs up, then gets a role); checkpoints assigned
- [ ] Tariffs reviewed in Admin › Tariffs (changes go through approval)
- [ ] **Admin › Health**: all production configuration items green
- [ ] Payments configured and switched to Live following §3

### 6.5 Operations
* **Daily:** check **Admin › Payments › Reconcile now** for open payments, and the Finance page against the Smobilpay portal.
* **Incidents:** forged QR codes, ID mismatches and plate mismatches are logged automatically in Incidents.
* **Key rotation:**
  * Smobilpay: enter the new keys in admin, run the test, and if Live is on, check that the checklist still shows a passing test.
  * `PAD_SIGNING_KEY`: rotating it invalidates the signature on every card already issued, so plan a re-issue.
* **Local development:** `npm run dev`, with embedded Postgres. For sample data, start the dev server with `PAD_DEV_TOOLS=1 PAD_BOOTSTRAP_CODE=<code>` and run `BOOTSTRAP_CODE=<code> npm run seed:dev`. It writes its local credentials to the git-ignored `.dev-seed.local.json`. It refuses to run against anything other than localhost or with `NODE_ENV=production`.
* **Local Smobilpay mock:** `npm run smobilpay:mock` (port 9099). Point `SMOBILPAY_SANDBOX_URL` at `http://127.0.0.1:9099/v2`.

---

## 3. Going live with Smobilpay

### 3.1 Getting the keys
1. **Merchant (collector) account.** Contract with Maviance/Smobilpay as a collecting merchant for PAD Smart Access. Their onboarding provides access to the Smobilpay collector administration portal.
2. **Sandbox (test) credentials** come in the Maviance welcome package, or on request through the Maviance Service Desk (https://maviance.atlassian.net/servicedesk).
3. **Live credentials.** In the Smobilpay collector administration, open the user profile and go to **"APIs Access Details"**. It shows the **public access token** and the **access secret**. Treat the secret like a bank password.
4. Ask Maviance to confirm, **for your account**:
   * the production base URL;
   * the cash-out service IDs for MTN MoMo and Orange Money (expected 20053 and 30053);
   * whether a callback URL must be registered;
   * settlement and fees.

### 3.2 Configuring the server
Set the environment variables listed in `.env.example` (§6.2 above). The minimum for payments is `PAD_DATA_KEY`, `PAD_SIGNING_KEY`, `SMOBILPAY_SANDBOX_URL`, `SMOBILPAY_LIVE_URL`, `SMOBILPAY_CUSTOMER_EMAIL` and `PAD_PUBLIC_URL`.

The keys themselves can either be set as variables (`SMOBILPAY_SANDBOX_PUBLIC_TOKEN`/`_SECRET_KEY`, `SMOBILPAY_PUBLIC_TOKEN`/`SMOBILPAY_SECRET_KEY`) or, better, **entered by the owner in Admin › Payments › Smobilpay API keys**. Keys entered in admin take precedence.

### 3.3 Switching to Live (step by step)
1. Sign in as the owner and open **Admin › Payments › Smobilpay API keys**.
2. Enter the **sandbox** token and secret with your MFA code. Click **Test connection** and confirm three green ticks (ping, MTN service, Orange service).
3. In **Admin › Payments**, switch to **Sandbox** (MFA). Buy a ticket with a Maviance test wallet. Check that the "Approve the payment on your phone" screen appears and that the ticket arrives once the test payment is confirmed. Then test a rejected payment. Scan the TEST ticket at a checkpoint.
4. Enter the **live** token and secret (MFA) and click **Test connection**.
5. Back in **Admin › Payments**, check that every item on the checklist is ticked. Click **Turn on live payments…**, type **GO LIVE**, enter a fresh MFA code and confirm. The red LIVE banner appears on all staff pages.
6. Make one small real purchase with your own wallet. Check the ticket, then check the payment in **Finance** and in the Smobilpay portal.
7. Brief gate agents: from now on, `SIMULATED` and `TEST` tickets show **red** at the gate.

To stop live payments in an emergency, the owner can switch back to Simulated or Sandbox (MFA). New purchases can also be suspended from **Admin › Payments › Simulated provider › Suspend new purchases**.

### 3.4 Go-live checklist
- [ ] Merchant contract with Maviance signed; settlement bank account and fees agreed
- [ ] Production base URL and the MTN/Orange service IDs confirmed by Maviance (`GET /cashout` works on your account)
- [ ] `NODE_ENV=production`, managed Postgres (`DATABASE_URL`), automatic backups on, restore tested
- [ ] `PAD_DATA_KEY`, `PAD_SIGNING_KEY`, `BETTER_AUTH_SECRET` generated (32+ random bytes) and stored in a secret manager
- [ ] `PAD_PUBLIC_URL` set to the https origin; callback URL `…/api/payments/smobilpay/callback` reachable (and registered with Maviance if required)
- [ ] `PAD_DEV_TOOLS` **not** set
- [ ] Owner enrolled with MFA; `PAD_BOOTSTRAP_CODE` rotated or removed afterwards
- [ ] Sandbox connection test passed; sandbox success, rejection and timeout purchases tested
- [ ] Live keys entered in admin; live connection test passed
- [ ] Switched to Live in admin (MFA + GO LIVE); one real low-value purchase verified end to end and reconciled
- [ ] Gate agents briefed (SIMULATED/TEST tickets are refused); support number on cards checked
- [ ] **Admin › Health** shows every production configuration item green

### 3.5 Points the Smobilpay documentation leaves unclear
* **Merchant account / KYC.** The docs say credentials come from the collector company's administration portal, which means a merchant (collector) account is needed. The KYC documents and approval steps are **not described publicly**; Maviance handles them at onboarding.
* **Production base URL.** The official Python SDK sample shows the staging URL `https://s3p.smobilpay.staging.maviance.info/v2`. The production URL used here (`https://s3pv2cm.smobilpay.com/v2`) comes from a community SDK and **must be confirmed with Maviance**. It is a configuration value, not code.
* **Service IDs.** 20053 (MTN MoMo cash-out) and 30053 (Orange Money cash-out) come from community integrations. The system looks up the actual `payItemId` with `GET /cashout`, and the connection test fails if a service is unknown.
* **Callback signature.** The callback sends `X-Signature` (40 hex characters), but the signing scheme is not documented. The system therefore never trusts callback content and always re-verifies with `verifytx`.
* **Reversals / refunds.** The API exposes the `REVERSED` status but no public refund endpoint for collections. Refunds go through the Smobilpay portal; the system records them through its refund approval workflow.

### 3.6 Smobilpay documentation used
* API home: https://apidocs.smobilpay.com/s3papi/
* Authentication (s3pAuth header, HMAC-SHA1 signature base string): https://apidocs.smobilpay.com/s3papi/Authentication.1578338286.html
* Concepts (quote, collect, verify, PTN/TRID): https://apidocs.smobilpay.com/s3papi/S3P-API-Concepts.1578338258.html
* API reference: https://apidocs.smobilpay.com/s3papi/API-Reference.2066448558.html
* Error codes and server responses: https://apidocs.smobilpay.com/s3papi/Error-Codes-&-Server-Responses.1578338301.html
* Libraries and sample code: https://apidocs.smobilpay.com/s3papi/API-Libraries-&-Sample-Code.2093744159.html
* Official SDKs: https://github.com/maviance/smobilpay-nodejs (signature generator), smobilpay-php, smobilpay-python (staging URL in `.env.example`), smobilpay-java

The signature code is checked against the **official documentation test vectors** (POST `1CLm+TQLwelkE+5Za+Vi+7G5M8U=`, GET `wff4LW5sueJe0K4Uzk7fHrjElGk=`) in `src/lib/pad/smobilpay.test.ts`.

---



## Staff desk address (keep this private)

Staff pages are not at `/admin`, `/checkpoint`, `/counter`, `/supervisor`, `/company`, `/security` or `/login`. Those addresses return the same 404 as any unknown page. The real desks live under a secret prefix, for example `https://your-host/<prefix>/admin`.

How the owner learns the address:

1. Set `PAD_STAFF_PATH` in the server environment to a 12–48 character lowercase slug (letters, digits, hyphens) that is not a public path (`buy`, `account`, `verify`, and so on). Restart the app. The staff login is `https://your-host/<PAD_STAFF_PATH>/login`.
2. If the variable is not set, the server generates a random slug, writes it to `{PGLITE_DATA_DIR or PAD_STATE_DIR or .pad-state}/.staff-path` with mode 0600, and logs the URL at start-up. Read that file on the server (it is not in the public zip or in Git).

How to change it: set a new `PAD_STAFF_PATH` (or delete the `.staff-path` file and restart so a new one is generated). Update the bookmark the team uses. The old address then 404s like any other typo.

Optional: `PAD_STAFF_IP_ALLOWLIST` is a comma-separated list of IPv4 addresses or CIDR ranges. Requests from other addresses receive the same 404, even with the correct prefix.

Tell search engines not to index staff pages (`x-robots-tag: noindex, nofollow`). Do not put the live prefix in public documentation, the sitemap, or the service worker cache list.
