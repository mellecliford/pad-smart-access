# PAD Smart Access — system documentation

**System:** PAD Smart Access, digital access tickets for the Port Autonome de Douala (Douala and Bonabéri)
**Owner:** Melle Cliford Senyuy, CEO of eveOps Group, port police officer with Douala Port Security (DPS, Police Portuaire)
**Built by:** eveOps Group
**Document date:** 3 December 2026 (Africa/Douala, WAT)
**Release:** production release with Smobilpay payments, hidden staff desk, optional public accounts, vehicle/truck cards, metric units and refresh-safe forms (git `master`, see §8)
**Users:** visitors, drivers and companies with a basic Android phone on 2G/3G paying with MTN MoMo or Orange Money; DPS agents at the gates; PAD counter, finance and administration staff.

---

## 1. System overview

PAD Smart Access replaces the paper gate pass. A visitor, driver or company:

1. **chooses an access** (person, vehicle, truck parking, company) and a period (day, week, month, custom);
2. **pays with mobile money** (MTN MoMo or Orange Money) through **Smobilpay**, the Maviance payment platform, approving the payment on their own phone;
3. **receives a digital access card** with a signed QR code. The card is issued **only after the operator has confirmed the payment**. The DPS agent scans it at the gate.

Staff use the same system for counter sales, gate scanning (camera QR, manual reference), supervision, finance and reconciliation, refunds, incidents, the audit log, and staff and role management. Every staff role has fixed permissions, and every staff member must use two-factor authentication (TOTP).

### Architecture

| Layer | Technology |
|---|---|
| Front end | React 19, TanStack Router/Start (server-side rendering), Tailwind CSS v4, bilingual EN/FR, PWA offline shell |
| Back end | TanStack Start server functions on Nitro 3 (Node), zod validation on every input |
| Database | PostgreSQL (Neon or any managed Postgres via `DATABASE_URL`); 7 SQL migrations run at deploy. Embedded PGlite is for local development only |
| Authentication | Better Auth (email or telephone and password only — no social login), staff TOTP MFA with step-up re-confirmation, role-based permissions, optional public accounts |
| Payments | Smobilpay S3P API v2 (`src/lib/pad/smobilpay.server.ts`), HMAC-SHA1 signed requests, server-side verification |
| Cards | `qrcode`, `pdf-lib`, `modern-screenshot` (PDF/PNG export), `jsqr` (camera scanner) |
| Secrets | AES-256-GCM encryption with `PAD_DATA_KEY`; HMAC signing with `PAD_SIGNING_KEY` |

The server has no default accounts and no sample data. The first owner (super-administrator) enrols with a one-time set-up code (`PAD_BOOTSTRAP_CODE`) and must confirm MFA.

---

## 2. Payments: the Smobilpay integration

### 2.1 Payment modes

The owner chooses the payment mode in **Admin › Payments**. It applies to the whole system at once.

| Mode | What happens | Tickets | At the gate when Live is on |
|---|---|---|---|
| **Simulated** | No provider call. Used for development, training and counter rehearsals | Watermarked `SIMULATED` | Refused (red, `not_live_ticket`) |
| **Sandbox** | Real, signed Smobilpay API calls against the Maviance **staging** platform. No real money | Watermarked `TEST` | Refused |
| **Live** | Real money through Smobilpay production (MTN MoMo, Orange Money) | No watermark | **Accepted** |

A banner on every staff page shows the current mode: amber for Simulated, blue for Sandbox, and red "LIVE PAYMENTS — real money" for Live. The buyer's payment screen also shows the mode.

### 2.2 How a payment works (Sandbox and Live)

1. **Price.** The server calculates the amount from the tariff table. The browser never sends a price.
2. **Service lookup.** `GET /cashout?serviceid=20053` (MTN) or `30053` (Orange) returns the `payItemId`. It is cached for one hour and can be pinned with an environment variable.
3. **Quote.** `POST /quotestd {payItemId, amount}` returns a `quoteId`. The server checks that the quoted amount equals the ticket price.
4. **Collect (once only).** An atomic database guard (`collect_started_at`) ensures there is exactly one `POST /collectstd` per payment. It sends `customerPhonenumber` (237…), `serviceNumber` (the 9-digit wallet), `customerEmailaddress`, `trid` (our payment ID, unique), `tag` (order reference) and, if configured, `callbackUrl`. Smobilpay returns a `ptn` with status `PENDING`, and the buyer gets the PIN prompt on the phone.
5. **Verify on the server.** `GET /verifytx?ptn=…` (or `?trid=…` if the collect answer was lost) is called when the buyer's page polls (every 10 s; Smobilpay asks for at most one check per 10 s per transaction), when the Smobilpay callback arrives, when the buyer uses "My money was deducted", and when staff click **Reconcile now**.
6. **Decision.** Only a server-verified status counts:

| Smobilpay result | System status | Ticket |
|---|---|---|
| `SUCCESS`, amount matches the quote | `succeeded` (single atomic transition) | **Issued** (once only) |
| `SUCCESS`, different amount | `amount_mismatch`, held for review | None |
| `ERRORED` 703202 (customer rejected) | `cancelled` | None |
| `ERRORED` 703201 (customer did not confirm) | `expired` | None |
| `ERRORED` 703108 (insufficient funds) | `failed / insufficient_balance` | None |
| `ERRORED` 703111/703112 (wallet limits), other codes | `failed` with the code | None |
| `PENDING` for more than 10 minutes | `timeout` (still re-checked for 24 h, so a late success issues the ticket) | Not yet |
| `REVERSED` (found by reconciliation) | `reversed` | Ticket set to reversed |
| Quote/collect refused by Smobilpay (HTTP error) | `failed / provider_*` (no money can have moved) | None |
| Collect timed out or network failure | stays `pending`, checked by `trid` | Only if verified |

**Guarantees.**
* The buyer's browser never decides the result. The public status call only *reads* the server-verified state, and any outcome a buyer sends is ignored outside Simulated mode.
* The callback is only a hint. Its body is never trusted: it triggers a server-side `verifytx`, and the endpoint always returns an empty 200.
* Every purchase is idempotent. The same idempotency key returns the same order, and a payment is never collected twice.
* Every step is written to `payment_events` and to the audit log.

### 2.3 Keys and the mode switch (admin)

* **Admin › Payments › Smobilpay API keys** has one card for Sandbox and one for Live. Each shows the endpoint, the masked public token (`••••••••abcd`), where the keys come from (entered in admin, or server environment variables), the last connection test (WAT time), and a **Test connection** button. The test runs `ping` plus the MTN and Orange cash-out lookups.
* Only the **owner (super-administrator)** can enter, replace or remove keys, and each change needs a fresh MFA code. Keys are encrypted with `PAD_DATA_KEY` (AES-256-GCM) and are **never sent back to the browser**. Saving new keys clears the previous test result. Every save, removal, test and refusal is audit-logged.
* The Smobilpay base URLs come only from server environment variables, never from the admin page, so a stolen admin session cannot redirect payment traffic (no SSRF).
* **Switching to Live** requires all of the following:
  * the owner role;
  * live keys stored;
  * a **passing live connection test in the last 24 h made with the current keys** (fingerprint match);
  * `PAD_DATA_KEY` and `PAD_SIGNING_KEY` set on the server;
  * a **fresh MFA code**;
  * typing **GO LIVE**.

  Switching to Sandbox needs a passing sandbox test plus MFA. Leaving Live also requires the owner. Every switch (from → to) and every refused attempt is audit-logged.

Screenshots: `screenshots-final/payments-settings-live-keys-d.png`, `payments-settings-sandbox-tested-d.png`, `payments-mode-go-live-confirm-d.png`, `payments-mode-live-active-d.png`, `payments-mode-sandbox-active-d.png`, `payments-mode-simulated-active-d.png`, `payments-live-banner-dashboard-d.png`.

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
Set the environment variables listed in `.env.example` (§6.2). The minimum for payments is `PAD_DATA_KEY`, `PAD_SIGNING_KEY`, `SMOBILPAY_SANDBOX_URL`, `SMOBILPAY_LIVE_URL`, `SMOBILPAY_CUSTOMER_EMAIL` and `PAD_PUBLIC_URL`.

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

## 4. Security

### 4.1 Security assessment
An attacker harness (`security/attack.mjs`) attacks a running copy of the system. **The original code was vulnerable to 12 of its 16 first attacks. With this release, all 21 attacks fail (21/21 safe), including the 4 payment attacks (C1–C4) and D1 (a public email sign-up does not create a staff-capable user).**

| # | Attack (OWASP 2025) | Severity | Fix | Result |
|---|---|---|---|---|
| A1 | Phone number alone lists a person's tickets and full national ID (A01) | Critical | Ticket code required; ID number never sent, only `······9012` | Blocked |
| A2 | Ticket page sends the full ID number (A01/A04) | High | Masked on the server | Masked |
| A3 | Rate limit bypassed by reformatting the phone number (A07) | High | Limit keyed on the normalised number | Blocked |
| A4 | Sweeping thousands of numbers from one client (A06) | High | Per-IP limits on all public lookups | 0/40 |
| A5 | Forging the card security code (A04) | Critical | HMAC-SHA256 with `PAD_SIGNING_KEY` | Not computable |
| A6 | Buyer's browser chooses the payment result (A06/A08) | High | Ignored; Sandbox/Live use only server-verified Smobilpay status | Ignored |
| A7 | Missing HTTP security headers (A02) | Medium | CSP, nosniff, Referrer-Policy, Permissions-Policy, COOP, HSTS | Present |
| A8 | SQL injection | — | Parameterised queries | Safe |
| A9 | Stored XSS via holder name | — | React escaping | Safe |
| A10 | Script disguised as a photo | — | Magic-byte check | Safe |
| B1 | First visitor becomes super-admin (A01/A07) | Critical | `PAD_BOOTSTRAP_CODE` required; **in production, owner set-up is closed if no code is set** | Refused |
| D1 | Unauthenticated `POST /api/auth/sign-up/email` creates a staff-capable user (A01) | Critical | Sign-up never writes `staff_profiles`; claim without the set-up code is refused; new staff are added only by an owner or admin in Admin › Staff | No staff profile |
| B2 | Brute-forcing step-up MFA (A07) | High | 5 tries per 10 min | Locked out |
| B3 | Replaying an MFA code (A07) | Medium | Last time-step stored | Refused |
| B4 | System admin promotes themself (A01) | High | Only the owner grants top roles; fixed role list | Refused |
| B5 | Staff APIs without login | — | Auth middleware | Safe |
| B6 | Forged or altered QR (A08) | Critical | Signed QR; red "FALSE CARD", incident and audit entry | Detected |
| C1 | Staff with payment rights (finance admin) replaces the Smobilpay keys (A01) | Critical | Owner-only, fresh MFA | Refused |
| C2 | Non-owner turns live payments on (A01) | Critical | Owner + keys + passing test + MFA + GO LIVE | Refused |
| C3 | Payment settings read or changed without login (A01) | High | Auth middleware | Unauthorized |
| C4 | Payment status for a wrong phone, or forged callback leaking data (A01/A08) | High | Reference + phone match; callback returns an empty 200 and re-verifies | Nothing leaked |

Proof files: `security/results-before.json` and `security/results-after.json`.

### 4.2 Other protections
* **Secrets:** Smobilpay keys, MFA seeds and stored identity data are encrypted with `PAD_DATA_KEY`. Values from before this release can still be read with a legacy key, but nothing new is written with it.
* **Gate rule:** with Live on, only tickets paid in Live mode open the gate. Older tickets issued before Live get the red `not_live_ticket` screen.
* **Developer tools:** the synthetic-data generator only works with `PAD_DEV_TOOLS=1` outside production, and never outside Simulated mode.
* **Limits:** 8 purchases per phone and 30 per IP every 10 minutes; payment status checks are rate-limited; Smobilpay connection tests are limited to 10 per 10 minutes.
* **Outbound calls:** https only (http only to loopback, for tests), with no embedded credentials, redirects refused and a 20 s timeout.
* **Staff desk address:** `/admin`, `/login`, `/checkpoint`, `/counter`, `/supervisor`, `/company` and `/security` are not public. They return the same 404 as any typo. The real desks live under a secret prefix (`PAD_STAFF_PATH`, 12–48 character slug). See `docs/DEPLOYMENT.md`. The live prefix is not in this document, the sitemap, `robots.txt`, or the offline cache list. Staff responses send `x-robots-tag: noindex, nofollow`. Optional `PAD_STAFF_IP_ALLOWLIST`. This is an extra layer on top of existing authorisation, rate limits, lockout and audit of staff login (5 failures / 15 min, then a 15 min lockout).
* **No social login:** Google and other OAuth providers are disabled for staff and for the public. Those routes 404 like any unknown path.
* **Staff accounts are not self-service:** the hidden staff login is Sign in only. The first owner can complete a one-time set-up with `PAD_BOOTSTRAP_CODE`. After that, new staff are created by an administrator in Admin › Staff (set a password for a new account, or assign a role to an existing email). A public `/api/auth/sign-up/email` or `/account/register` never grants staff access.
* **Public phone lookup** still requires the last 4 of the ticket or the ID. Checkpoint agents can search by payment or registration telephone only on the hidden staff desk; IDs are masked; the search is rate-limited and audit-logged (`access.phone_search`).
* **Signed QR (PAD3):** new tickets sign the QR with HMAC-SHA256 bound to the ticket reference, the validity window (start and expiry) and the registration plate. A copied QR cannot be paired with a changed date or an edited plate. Tickets already issued with PAD2 (reference only) still verify. The public verify page and the checkpoint check the signature on the server; a forged signature is rejected. The card also prints a short authenticity seal and, on vehicle and truck cards, a four-character plate check, both derived from the signing key. The secret key is never printed or sent to the browser.
* **Past access dates:** the buy form, the counter (same form) and company bulk purchase set the date field `min` to today in Africa/Douala and refuse an earlier day, in English and French. The server rejects the same, including a crafted API request or a restored draft that still holds a past date. Today itself is allowed.


---

## 5. Features

### 5.1 The access card
*Front:* the official header (motto of the Republic of Cameroon, PAD logo, DPS shield), the national flag stripe and a **status bar** (VALID TICKET / VALID FROM START DATE / EXPIRED, plus used, cancelled and test) with a live ticking clock; tickets not paid in Live mode no longer show a yellow **SIMULATED** banner on the card (the payment mode itself is unchanged). A yellow **TEST** banner and revoked or reversed markings remain. It also shows:
* the holder's photo;
* the access class letter (P/V/T/C/S);
* the masked ID and the vehicle plate;
* the validity dates;
* the ticket number and the 6-character keyed security code;
* the **signed QR** (PAD3 on new tickets, PAD2 still accepted);
* a holographic authenticity seal with a short server-derived code;
* a faint photographic background of the Wouri Mbéatoè (Cameroon ghost shrimp), under the drawn facing prawn pair, so text, photo, QR and the security code stay readable;
* the amount with the MTN or Orange logo and the payment reference;
* microtext and a guilloche rosette that differs on every card;
* a card-wide holographic laminate and a sheen on the official header.

*Back:* bilingual rules (a calendar-day pass is valid all day until midnight, Africa/Douala, and can be used for entry during that day), the accepted gates, the entry type, the helpline, the "Check a card" address, and an ICAO-style MRZ strip.

*Export:* PDF of both sides, PNG, share and print.

### 5.1a Vehicle and truck cards
Vehicles get their own card, different from the person card at a glance (about 3 m away):

| | Person | Vehicle (up to 3.5 t) | Truck (over 3.5 t, parking, tractor-trailer, tanker) |
|---|---|---|---|
| Header colour | navy | **teal** | **amber with black/yellow hazard stripes** |
| Class banner | small letter P | big **V** + vehicle icon, "VEHICLE ACCESS / ACCÈS VÉHICULE" | big **T** + truck icon, "HEAVY VEHICLE · TRUCK / POIDS LOURD · CAMION" |
| Hero | holder photo and name | **plate number** (large, black on white, CMR strip) | **plate number** on a yellow plate |
| Background | guilloche rosette | tread-pattern security background, seeded per ticket | same, plus hazard stripes |

The vehicle card shows the type, make/model, colour, gross weight, length, company, purpose, and the allowed gates or zones. The truck card adds the axles and the cargo. The driver's photo, name and masked ID are secondary. The back has the vehicle rules in English and French; the truck rules mention the weighbridge. The back also carries a vehicle MRZ line (`VH<PLATE<<date<nAX<`).

All security features are the same as on the person card:
* the signed QR;
* the keyed security code;
* the live clock and the status ribbon;
* TEST and revoked or reversed banners (the yellow SIMULATED banner is no longer shown on the card);
* the microtext, which repeats the plate, and the machine-readable line, which also carries the plate;
* the holographic rim, laminate and authenticity seal.

Which card a ticket gets (`cardKind`) depends on the declared vehicle type, the service and the declared gross weight. A bus is never shown as a truck.

New data comes in through migration `0008_vehicle_details.sql`. It adds to orders, tickets and the company fleet:
* the vehicle type, make, model and colour;
* the axles, the gross weight in kg and the length in m;
* the cargo or purpose.

These are entered in the purchase form (and the counter, which uses the same form) and in the company fleet form, in English and French. Colour, make, vehicle type, purpose or cargo, axles (2–12 plus a write-in) and identity-document type are **dropdowns**. Every one of those lists includes **Other**, which reveals a text box. The value stored is the listed label or the typed text, never the word “Other”. If Other is selected and the box is empty, a required field is treated as unfilled; an optional field may stay empty. Tariff catalogues, payment method (MTN / Orange) and priced duration bands stay closed lists, so a purchase always matches a tariff or a payment provider. Units remain metric only (kg, t, m). The server checks:
* a plate is required for every vehicle ticket;
* the declared gross weight must match the tariff: more than 3 500 kg is refused on the "up to 3.5 t" tariff, and 3 500 kg or less is refused on the "over 3.5 t" tariff.

The checkpoint scan result shows the **plate stored on the server**, labelled as a server record, so the agent compares the physical plate and the card with that record and does not trust a photograph or an edited image alone. The printed PDF vehicle card has the same plate box, keyed check and microtext.

### 5.1b Metric units
Metric units are used throughout:
* **Weight:** in kg below 3.5 t (`3 050 kg`) and in tonnes above (`38.5 t`, or `38,5 t` in French). The input accepts kg or t, with a decimal comma or point, and shows the converted value (`= 38.5 t (38 500 kg)`).
* **Length:** in metres (`16.5 m`).
* **Thousands:** grouped with a space, in SI style.

The tariffs read "Vehicle up to 3.5 t (gross weight)" and "Vehicle over 3.5 t (gross weight)". Containers are described in metres, for example "6 m (20 ft)". No imperial unit is used anywhere in the system.

### 5.1c Refresh-safe forms
**Cause of the bug.** Refreshing a page sent the user back and emptied the form, for two reasons:
* **The form lived only in memory.** On /buy and /counter, the step, service, tariff, duration and every typed field were kept only in React memory. A refresh rebuilt the page from scratch, back at the period chooser with an empty form.
* **The offline cache sent people to the home page.** On installed copies, the offline cache answered any failed page load with the cached home page (`caches.match("/")`), so a refresh on a weak connection looked like the app "going back". It also cached every page by its full address, including staff pages.

A third, smaller cause: when a staff session had ended, sign-in always returned to /admin, not to the page the agent was on.

**Fix.**
1. **The step and selection are in the address**, for example `/buy?term=week&service=vehicle&item=ti_veh_heavy&band=0_12&step=2`, on both /buy and /counter. A refresh lands on the same step. The browser Back button goes to the previous step, not off the page.
2. **Drafts save automatically**, per form, 400 ms after typing stops, to `sessionStorage`. The draft survives a refresh and is erased when the tab is closed or after 12 hours. On reload, a "Draft restored · Clear" notice appears. The draft is erased after a successful purchase or save. This covers the purchase and counter wizard, the company fleet form, and the admin company, staff and refund forms.
3. **Sensitive fields are never stored on the device:** the full ID number, the photograph, MFA codes and payment keys. The payment PIN is never typed on the site at all. After a refresh the user re-enters only the ID number. The form says so, and if they were further on, it waits at the identity step.
4. **The idempotency key is kept in the draft.** Submitting again after a refresh never creates a second order or a second debit. A mobile-money payment waiting for the phone **resumes polling** after a refresh, instead of starting over.
5. **The offline cache was rebuilt** (`pad-shell-v4`):
   * it never falls back to the home page;
   * it keeps only public pages, by path, and never redirects or staff pages;
   * when offline with no copy, it shows a small "No connection, your form is saved, Retry" page that reloads the **same** address.
6. **Staff sign-in returns to the same page and step** (`/login?next=…`). Only same-site paths are accepted.

Real refreshes in headless Chromium are tested by `security/refresh-e2e.mjs` (31 checks, §7).


### 5.1d Hidden staff desk and faster staff session
Staff links are no longer on public pages. Guessing `/admin` does not reveal a login. The owner learns and changes the address as described in `docs/DEPLOYMENT.md`.

**"Checking staff session…" hang — cause and fix (measured on localhost, Africa/Douala).** The staff frame always server-rendered that message, then waited for JavaScript plus `get-session` and a client-only `myAccess()` call, with no timeout. A signed-out visit to `/admin` spent about **55 ms** to first HTML (still showing the spinner) and about **1 141 ms** before the redirect to login. The login form itself was already fast (~69 ms). `get-session` was ~9 ms when warm.

**Fix:** the session is loaded on the server (`loadStaffGate` in the route `beforeLoad`) so the dashboard or the login appears in the first HTML. The login page is not wrapped in the staff frame. If the check has not finished in 8 s, the page shows a clear error and a Retry button. After this change, opening a signed-out desk should redirect immediately from SSR rather than waiting for the client waterfall. Measured after the restart with this code: see §7.1 (60 ms redirect, 51–233 ms to the login form, no spinner).

### 5.1e Language
On a first visit the site follows the phone or browser language: French if the tags start with `fr`, English if they start with `en`, otherwise French. A saved choice (cookie `pad-lang` and `localStorage`) always wins. The server uses the cookie, then the `Accept-Language` header, so the first HTML is already in the right language.

### 5.1f Access-type selector and form load time
The access-type row on `/buy` was a horizontal scroller. Users on a 360 px phone could not see all four options. It is now a wrapping **2×2 grid of large tap cards** on phones (`grid-cols-2`) and **four columns** from the `sm` breakpoint. Staff navigation wraps instead of scrolling sideways. The public tariffs table no longer uses `overflow-x-auto`. Admin data tables may still scroll, because they are not form chip-rows. Screenshots: `/workspace/pad/screenshots-final/buy-access-types-360.png` (and `-fr`, `-3g`).

**Form delay — cause and fix (measured, Africa/Douala).** The purchase wizard was `lazy()`-loaded, so `/buy` first HTML was only "Opening the form…". The form also waited on `draft.ready` (a `useEffect`, starts false) and showed "Chargement…", and it waited for `getCatalog()` even though `starterCatalog` was already in the bundle.

Before: on Wi-Fi, HTML in 2 263 ms and buttons only after **5 806 ms**, first paint "Chargement…". On a slow 3G throttle the form was still loading at 45 s.

**Method chosen:** render the wizard eagerly, embed `starterCatalog` in the SSR HTML, do not gate the first paint on drafts or a catalog fetch, refresh the catalog in the background and cache it in `sessionStorage` for 6 hours (stale-while-revalidate). Step changes stay client-side (URL search params, no extra document request). The public pages do not load PGlite in the browser.

After: Wi-Fi layout in **152 ms** (HTML commit 38 ms, SSR visible 122 ms). Slow 3G (50 kB/s, 400 ms RTT, 4× CPU) layout in **542 ms**, under the 1 s target. The first HTML already contains the four access-type buttons (e.g. "Accès personnel" when the language is French).

### 5.1g Order summary
The access date is compulsory and is not pre-filled with today. The buyer (and the company bulk form) must choose a date before continuing or paying. A refresh restores a date the user already chose; a brand-new form, or an old draft that only stored the automatic today with no other typed fields, stays empty.

Before payment, the form shows a clear breakdown: service, tariff, duration, quantity, unit price, total in FCFA, and the payment method. The total is large and readable (`data-testid="order-summary"` / `order-total`), in English and French, on a mobile-width layout. The payment step repeats the amounts next to the wallet choice.

### 5.1h Optional public accounts
Individuals and companies can create an optional account (email or telephone plus password, no social login) at `/account`. Guest purchase without an account still works. A signed-in purchase is attached to the account. Users can list their tickets (status, expiry), open/share/download the card, renew, and claim a guest ticket with the reference and the telephone used at purchase (no IDOR: a ticket already attached to another account is refused; IDs stay masked).

Public registration is separate from staff: `/account/register` creates a customer or company account only. Companies register as **pending** and cannot use company tariffs or bulk purchase until a staff member approves them in Admin › Companies. After approval they can buy for 1–50 people or vehicles in one go (manual list or CSV: name, phone, ID number, plate) and track orders, used/expired tickets, payments and receipts. Bulk purchase is rate-limited. Self-registered companies start pending; companies created by staff stay approved as before.

Migration `0009_accounts_and_staff_ops.sql` adds `public_accounts`, `orders.quantity` and `orders.bulk_id`. SMS verification is not offered (no SMS gateway yet); email verification can be added when SMTP is configured.

### 5.1i Checkpoint search by telephone
On the hidden checkpoint desk, an agent can search by the payment number or the registration number. Matching tickets are listed with a masked ID and telephone. The agent must open the ticket and confirm the name and photograph before authorising. The public "tickets by phone" API is unchanged and still requires the last 4 of the ticket or the ID.

### 5.2 Public pages
* Home, Tariffs, Buy, How it works, Conditions, Help, and optional **My account** (`/account`, `/account/login`, `/account/register`, `/account/company`).
* **Retrieve** a ticket (reference + phone + code).
* **"My money was deducted"** recovery: it re-checks the payment with Smobilpay and never starts a second debit.
* **/verify "Check a card"** for anyone outside the staff app. The name is masked.

### 5.3 Built for Cameroonian phones
* The buy form is server-rendered with the tariff starter list (see §5.1f), so a slow-3G phone sees the four access types in well under a second.
* The home page is about 340 KB gzip, and the JavaScript is within the 365 KB budget for low-end Android.
* The QR scanner library loads only when it is needed.
* Photos are shrunk to 640 px on the phone (about 10× less data).
* There is an offline banner and a cached shell, and the copy is short and bilingual.
* The payment-pending screen explains the USSD fallback: MTN `*126#`, Orange `#150*50#`.

---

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

## 7. Testing and verification (1 Dec 2026, WAT)

Each harness ran against a fresh database.

| Test | Result |
|---|---|
| `npm test`: unit tests, including the Smobilpay signature vectors, client vs. signature-checking mock, error mapping, gate rules, card type and metric formatting | **79/79 pass** |
| `security/refresh-e2e.mjs`: real page refreshes in headless Chromium (desktop and mobile), see §5.1c | **31/31 pass** |
| `security/payments-e2e.mjs`: every mode end to end against the mock (see below) | **39/39 pass** |
| `security/attack.mjs`: attack harness | **20/20 safe** |
| Production build (`NITRO_PRESET=node-server`, `NODE_ENV=production`) | Pages 200; owner set-up refused without `PAD_BOOTSTRAP_CODE`; callback returns an empty 200 |

The end-to-end run covers:
* the default Simulated mode and the `SIMULATED` watermark;
* secrets never present in pages or API answers;
* the sandbox connection test;
* the switch refused without a test, then accepted with MFA;
* pending → server-verified SUCCESS → `TEST` ticket;
* a forged SUCCESS callback ignored;
* the idempotent replay (one collect);
* rejected, expired, insufficient funds, pending-then-success, amount mismatch, and a reversal found by reconciliation;
* live refused without keys, without a test, without GO LIVE and with a wrong MFA code;
* live switched on through the admin page;
* the red LIVE banner;
* an Orange purchase using service 30053;
* a live ticket with no watermark that opens the gate;
* simulated and sandbox tickets refused in Live;
* dev seed refused, and live keys that cannot be removed while Live is on;
* the switch back to Simulated;
* audit entries for every step.

The refresh run covers:
* the step, period, service, tariff and duration kept in the address after a refresh;
* the details step restored with the draft notice;
* the ID number absent from `sessionStorage` and `localStorage`, and not restored;
* Back moving one step;
* a refresh on the payment step returning to the identity step only to re-enter the ID;
* a truck ticket issued with the truck card and the plate as hero;
* the draft cleared after purchase, and a clean form after another refresh;
* the server refusing 38.5 t on the light tariff and a vehicle ticket without a plate;
* on mobile: a refresh mid-form, then Clear;
* the counter staying on its step;
* the admin company form draft restored, then cleared on save;
* a signed-out staff refresh going to `/login?next=…` with the same page, and off-site `next` addresses ignored;
* the offline cache with no home-page fallback and no staff-page caching.

The 13 template tests under `scripts/` (`npm run test:template`) fail identically on the original code. They test the hosting template's build tooling, not this system.

### 7.1 Additional checks (3 Dec 2026, Africa/Douala)

The dev server was restarted with a fresh `PAD_STAFF_PATH` (local test slug only, not a production secret) and a fresh PGlite directory for each harness.

| Test | Result |
|---|---|
| `npm test` (staff-path, IP allowlist, blocked social routes, first-visit language, plus the previous suite) | **85/85 pass** |
| Typecheck (`tsc --noEmit`) | Clean |
| `security/refresh-e2e.mjs` (English `Accept-Language` in the test browser) | **31/31 pass** |
| `security/payments-e2e.mjs` (mock reset first; leftover collects from earlier runs had caused 36/39) | **39/39 pass** |
| `security/attack.mjs` | **20/20 safe** |

**Staff session (after the SSR fix), localhost, Africa/Douala.** Signed-out visit to `/{secret}/admin` is a 307 to the hidden login in **60 ms** (curl, no follow). The login form is in the first HTML (**51 ms** curl; **192–233 ms** to a usable form in a 360 px Playwright phone, including JS). The page does **not** show “Checking staff session…”. Before the fix, the same signed-out visit spent **1 141 ms** on that message before redirecting. Direct hidden login has no Google or other social buttons.

**Unprefixed staff URLs** `/admin`, `/checkpoint`, `/counter`, `/supervisor`, `/login`, `/company` and `/security` all return **404** in 6–8 ms with the same “Page not found” view as an unknown typo (`data-testid="not-found"`, no staff hint). `/{secret}/login` returns **200** with the staff form and `x-robots-tag: noindex, nofollow`.

**Social login.** `/auth/popup` is the branded 404. `/api/auth/sign-in/social` and `/api/auth/callback/google` return 404 and are not passed to Better Auth (a first check had followed a 302 to an OAuth error page; the dev middleware now ends those `/api/auth` social routes). `/api/auth/get-session` and email sign-in still work.

**Public header.** The header and mobile menu have **My account**, not Staff, and no `/admin` or `/login` link (`home-header-360.png`).

**Screenshots** (360 px unless noted), in `/workspace/pad/screenshots-final/`:
* `admin-404-360.png` and `typo-404-360.png` — the same 404
* `staff-login-hidden-360.png` — hidden staff login, Sign in only (no “Create staff account”)
* `buy-access-types-360.png` — all four access types visible in a 2×2 grid
* `order-summary-360.png` — breakdown and large FCFA total
* `checkpoint-phone-search-payer-360.png` and `checkpoint-phone-search-registration-360.png` — payment number and registration number, masked ID
* `account-dashboard-360.png` — individual ticket list
* `company-pending-360.png`, `company-bulk-360.png`, `company-tracking-360.png` — company desk (approval gate, bulk form with the duration-band picker, footer)

Buy-form load timings remain in §5.1f (152 ms Wi-Fi, 542 ms slow 3G after the SSR + starter-catalog change).

### 7.2 Staff sign-up lockdown (3 Dec 2026, Africa/Douala)

The hidden staff login no longer defaults to “Create staff account” and no longer offers self-service registration. It shows **Sign in** only. The one-time owner set-up form appears only when no super-administrator exists, and it still requires `PAD_BOOTSTRAP_CODE`. After an owner exists, a signed-in account without a staff profile sees “This account is not staff” rather than a claim form. New staff are added from Admin › Staff (create with a password, or assign an existing email). Customer registration at `/account/register` is unchanged and stays separate.

| Test | Result |
|---|---|
| `npm test` (adds owner-set-up policy: closed once an owner exists, and closed in production without a set-up code) | **88/88 pass** |
| Typecheck (`tsc --noEmit`) | Clean |
| `security/attack.mjs` (fresh PGlite directory; includes new D1) | **21/21 safe** |

D1: an unauthenticated `POST /api/auth/sign-up/email` returned HTTP 200, `myAccess.profile` was none, the dashboard refused staff access, and `claimSuper` without the set-up code was refused.

**Company layout.** `company-bulk-360.png` and `company-tracking-360.png` from the earlier full-page capture looked as if the bottom nav overlapped the footer and the footer appeared twice. The live page has **one** `<footer>` and **one** fixed mobile nav (`PublicShell`). Viewport shots at 360×800 (not `fullPage`) show the Pay button clear of the nav, the duration-band picker (0–12 / 12–24 / 24–48 h) on the bulk form when a bands tariff such as Bus is selected, and the footer copyright above the nav. The doubled footer was a Playwright `fullPage` stitch of the sticky header and fixed nav, not a second footer in the document. Evidence: `company-bulk-360.png`, `company-tracking-360.png`, `company-footer-viewport-360.png`.

### 7.3 Access date is required, not automatic (4 Dec 2026, Africa/Douala)

The buy, counter and company bulk forms no longer pre-fill today’s date. The access-date field starts empty, is marked required, and Continue / Pay stay disabled until a YYYY-MM-DD date is chosen, with the message “Choose the access date to continue.” / “Choisissez la date d'accès pour continuer.” Session drafts still restore a date the user picked. An old draft that only stored the automatic today, with no other typed fields, is left empty; names, phones and other typed fields are kept.

| Test | Result |
|---|---|
| `npm test` (includes access-date restore rules) | **94/94 pass** |
| Typecheck (`tsc --noEmit`) | Clean |

Screenshots (360 px): `buy-access-date-required-360.png`, `company-bulk-access-date-360.png`.

### 7.4 Card status bar and Wouri prawn (4 Dec 2026, Africa/Douala)

The full-width coloured status bar (status text on the left, live clock on the right) is unchanged: **VALID TICKET** / **TITRE VALIDE**, **VALID FROM START DATE** / **VALABLE À PARTIR DU DÉBUT**, **EXPIRED** / **EXPIRÉ**, plus used, cancelled and test. The bottom decorative icon row is the original set of eight tradition marks (wave, pirogue, star, ndop, mangrove, net, palm, bridge). Truck cards again end with the hazard stripe only. A facing pair of **Mbéatoè**, the Wouri ghost shrimp (*Lepidophthalmus turneranus*), the prawns that gave Cameroon its name, is drawn on the front of each card: navy, to the right of the class badge on the person card; gold, on the right of the class banner on the vehicle and truck cards. They do not cover the name, photo, plate, dates, QR or security code.

| Test | Result |
|---|---|
| `npm test` | **98/98 pass** |
| Typecheck (`tsc --noEmit`) | Clean |

Screenshots (360 px): person, vehicle and truck cards in valid, not-yet-valid and expired states (`card-person-valid-360.png`, `card-person-not-yet-valid-360.png`, `card-person-expired-360.png`, `card-vehicle-valid-360.png`, `card-vehicle-not-yet-valid-360.png`, `card-vehicle-expired-360.png`, `card-truck-valid-360.png`, `card-truck-not-yet-valid-360.png`, `card-truck-expired-360.png`). Account login and registration shots from earlier in the day remain.

### 7.5 Day-pass validity, card hardening and Other in dropdowns (4 Dec 2026, Africa/Douala)

* **All-day validity.** `entry_mode === "single"` day passes (person, company, motorcycle; and any other calendar-day pass) are not set to `consumed` on first entry. Each entry is written to the access log. The ticket stays valid until 23:59:59 Africa/Douala on the selected day (it expires at the start of the next day). A previously consumed day pass that is still inside that window is valid again and can be used for entry; if the day has ended it shows **EXPIRED**, not USED. Truck parking sold as 12 h / 24 h / 48 h bands (`entry_mode === "parking"`) and vehicle access sold as duration bands with exit-consume (`entry_mode === "entry_exit"`, `ti_veh_light` / `ti_veh_heavy` / bus) were left unchanged.
* **Past access dates.** Client and server refuse a date before today in Africa/Douala. The date input `min` is today. The bilingual message is: “The access date cannot be a past day. Choose today or a later date.” / “La date d'accès ne peut pas être un jour déjà passé. Choisissez aujourd'hui ou une date ultérieure.” A draft that still holds a past date is not restored. Today is allowed.
* **Simulation banner.** The yellow “SIMULATED. Not valid for port access.” banner is no longer shown on person, vehicle or truck fronts when the watermark is SIMULATED. Admin payment-mode controls were not changed. TEST and revoked or reversed banners remain. Staff payment screens can still show their own mode indicator.
* **Prawn photograph.** A generated photographic side-view of the Wouri Mbéatoè is saved at `public/brand/mbeatoe-prawn.jpg` and used as a low-opacity card background. The drawn facing prawn pair is kept.
* **Holographic stamp.** Card-wide laminate, header sheen, and a circular authenticity seal labelled “Authenticity seal” / “Sceau d'authenticité”, showing a short server-derived code (for example `AB12-CD34`). The signing key is not printed or imported into the client card view.
* **Cryptography.** Module `src/lib/pad/ticket-crypto.ts`. New tickets issue `PAD3.<reference>.<10-char MAC>` over `reference:starts:expires:plate`. PAD2 remains accepted. Public verify and checkpoint check the signature on the server. A PAD3 code with no matching ticket is unknown, not forged. A changed window or plate fails verification.
* **Plate protection.** Guilloche, repeating plate-and-reference microtext and a holographic sheen sit on the plate; the characters stay readable. The four-character `plateCheck` is in the green CMR band. The checkpoint labels the plate as the server record. The PDF vehicle card has a plate box, check and microtext. The plate is already in the vehicle-front microtext and the vehicle-back MRZ; the PDF footer also includes it.
* **Dropdowns and the Other rule.** Colour, make, type, purpose, cargo, axles and identity-document type use a dropdown with **Other** and a write-in box, on the public buy form, the counter, and the company fleet form. The typed value is stored, not “Other”. Other with an empty box is unfilled when the field is required. Exceptions (closed lists, no Other): tariff catalogue selects, MTN/Orange payment method, and priced duration-band selectors, because those must match a priced tariff or a payment provider. The kg/t unit selector stays metric only.
* **Proposed answers** for questions on piracy and phishing are in `/workspace/pad/PROPOSED-ANSWERS.md` (English and French).

| Test | Result |
|---|---|
| `npm test` (includes ticket-crypto and access-date cases) | **111/111 pass** |
| Typecheck (`./node_modules/.bin/tsc --noEmit`) | Clean |

New screenshots (360 px; earlier state shots were kept): `card-person-prawn-holo-360.png`, `card-vehicle-prawn-holo-360.png`, `card-truck-prawn-holo-360.png`, `card-vehicle-plate-secure-360.png`, `buy-vehicle-colour-360.png`.

Code commit: `faf986a`.

---

### 7.6 Card design: stamps and holographic features (4 Dec 2026, Africa/Douala)

Research note: `docs/CARD-SECURITY-RESEARCH.md` (PRADO glossary, AAMVA DL/ID guidelines, ID-card producers). Added to person, vehicle and truck cards:

* **Front:** inked circular official stamp (port / DPS, issue date; red, blue on trucks) next to a large holographic foil starburst seal with the seal code; holographic diffractive patch on the photo corner; diagonal holographic stripe across the person photo; windowed holographic security thread in the left margin; repeating rainbow emblem laminate; rainbow background printing in each card's own colours; colour-shifting class letter (P, V); foil line under the header; ghost portrait behind the personal data; red vertical serial number; rainbow microtext. The Wouri Mbéatoè photograph is now a clearly visible band (class row on the person card, a band above the driver on vehicle and truck cards). The drawn facing pair was removed in §7.7.
* **Back:** security thread, emblem laminate, foil seal with its code, and an issuing-authority signature with the official stamp over it.
* **Unchanged:** the full-width status bar and LIVE clock, the tradition icon row, the truck hazard stripe, the signed QR, the security code, plate protection and validity rules. The yellow SIMULATED banner stays off the card.
* **Still subtle by design:** the ghost portrait and the emblem laminate (kept light so text stays readable). Tilt-only effects (latent image, real diffraction) cannot be reproduced on a screen; animation is used instead and stops when the phone asks for reduced motion.

| Test | Result |
|---|---|
| `npm test` | **111/111 pass** |
| Typecheck | Clean |

Screenshots (360 px): `card-person-design-360.png`, `card-vehicle-design-360.png`, `card-truck-design-360.png`, and backs `card-person-design-back-360.png`, `card-vehicle-design-back-360.png`, `card-truck-design-back-360.png`.

### 7.7 Card wording per ticket, CLASS, signature upload (4 Dec 2026, Africa/Douala)

* **Drawn prawn pair removed** from the person card and from the vehicle and truck class banners. The photographic Wouri band and its caption stay.
* **Validity sentence on every back now describes that ticket** (English and French), computed from the ticket's own start and end (`src/lib/pad/card-validity.ts`). It is point 3 on every back; point 5 on the person back is the lost-or-stolen line and is unchanged. The validity rules themselves are unchanged.
  * One calendar day: "Valid all day on {date}, until midnight (Africa/Douala). It can be used for entry at any time that day."
  * Several calendar days: "Valid for {N} days: from {date} at 00:00 to {date} at 23:59 (Africa/Douala). It can be used for entry at any time on each of those days."
  * Duration band: "Valid for {H} hours: from {date, HH:mm} to {date, HH:mm} (Africa/Douala). It expires at that exact time." (H includes any extra 12 h periods.)
  * "Entry type" no longer says "Single entry" for a day pass: it says "Valid all day" ("Valid all day, each day" for several days).
* **CLASS** (P pedestrian, V vehicle, T truck park, C company, S stevedoring; motorcycle uses the vehicle card): the word CLASS/CLASSE with the letter is on the fronts of vehicle and truck cards (the person front already shows its class row), and on the backs of all three as "Access class".
* **Card signature admin** (admin, under the hidden staff path, "Card signature"; permission `settings`, i.e. super administrator and system administrator). Edit the signatory's optional name and title in English and French. Upload a scanned signature (PNG, JPEG or WebP, 400 KB, 16 to 3000 px). The server checks the magic bytes, strips metadata (EXIF, text chunks, XMP, ICC), rejects animation and oversize images, and stores it in `app_settings`. The card shows it in a fixed 160 × 44 px box with `object-fit: contain` and hidden overflow, so it can never reach the stamp. The drawn signature is the fallback when no image is stored. A live preview shows exactly the box.
* Tests: 128/128 (after §7.8). Screenshots (360 px): `card-{person,vehicle,truck}-design2-360.png`, `card-{person,vehicle,truck}-design2-back-360.png` (uploaded sample signature), `card-person-back-default-signature-360.png`, `admin-signature-360.png`, `admin-signature-empty-360.png`.

### 7.8 Managed gates and checkpoints (4 Dec 2026, Africa/Douala)

* **Known gates seeded** (migration `0010_gates.sql`): A0, A1, A2, A3, B2. **A3 is Bonabéri**: the existing Bonabéri record keeps its id (`cp_bonaberi`) and becomes code A3, name "A3 · Bonabéri", so staff already linked to it stay linked. Gate 1 and Gate 4 are left active and untouched, with their staff links; staff can deactivate them from admin. The new gates accept all five access categories until staff narrow them.
* **The dockers gate is not created.** Its name and code were not given. Staff add it from the admin page.
* **Admin › Checkpoints** (admin, under the hidden staff path) now lists every gate and checkpoint with code, English and French name, kind, status, staff count and accepted categories. Authorised staff (permission `gates`: super administrator, system administrator, operations administrator) can add, edit and deactivate or reactivate. Security supervisors can view the list. Kind and status are dropdowns with Other and a write-in box (the typed value is stored). Only status "operational" accepts entries and shows on cards. Nothing is deleted, so scan history stays. All changes are audited.
* **Cards and agent screens read the list.** "Accepted at" on the card back and "Gates / zones" on the vehicle and truck fronts now come from the operational gates for that ticket's category, in the managed order, in English or French. The supervisor screen and the staff-assignment list read the same records. A gate that is not operational makes scans at that gate refuse the ticket (red), so a deactivated gate cannot admit anyone. Staff linked to a deactivated gate are not moved and are reported to the administrator.
* Cache: cards pick up a change at once on the same server and within one minute on others.
* Tests: `src/lib/pad/gates.test.ts` (9 tests): validation, write-in values, permissions, seeded gates (A0, A1, A2, A3 Bonabéri, B2, Gate 1 and Gate 4 kept, no dockers gate), create, edit, deactivate, reactivate, duplicate codes, staff on Gate 4 not reassigned. **128/128 pass**, typecheck clean.
* Screenshots (360 px): `admin-gates-360.png`, `admin-gates-add-form-360.png`, `admin-gates-deactivated-360.png`, `card-person-back-gates-360.png`, `card-vehicle-back-gates-360.png`, `card-person-back-gates-after-add-360.png` (a throwaway demo gate added in a throwaway database).

### 7.9 Class chip on the vehicle and truck photo band, and signature media upload (4 Dec 2026, Africa/Douala)

* **Class chip:** the vehicle and truck fronts now show the same left-side chip as the pedestrian card, on the Wouri photograph band: letter V beside CLASS / VEHICLE, or letter T beside CLASS / TRUCK (French: Classe / Véhicule, Classe / Camion). The photograph is moved to the right of the band so the chip stays readable. The existing CLASS V / CLASS T badge in the dark banner above the status bar is kept. The backs are unchanged.
* **Signature media upload:** Admin › Card signature no longer shows a bare "Choose File" control. It has two buttons, in the same style as the purchase form: "Upload signature" / "Importer la signature" (gallery) and "Take a photo" / "Prendre une photo" (camera). If a phone leaves the file type empty, the type is read from the magic bytes (PNG, JPEG or WebP). SVG and animated images (GIF, animated WebP, APNG) are refused. The 160 × 44 px box, name and title fields, preview, drawn-signature fallback, and the staff-only save check are unchanged.
* Tests: 130/130, typecheck clean.
* Screenshots (360 px, new names): `card-{person,vehicle,truck}-class-band-360.png`, `card-vehicle-class-band-fr-360.png`, `card-truck-class-band-fr-360.png`, `admin-signature-media-360.png`.

### 7.10 Official price structure: daily, weekly and monthly (4 Dec 2026, Africa/Douala)

* **Three stored prices per access tariff** (`price_day`, `price_week`, `price_month`, migration `0011_period_prices.sql`, also in the starter catalog so a fresh database matches). The server quote is the only authority, for online, counter and company purchases. Nothing is ever calculated as daily × 7 or × 30.
* **Prices stored (XAF, day / week / month):** Personal access 1 500 / 8 350 / 23 850. Vehicle up to 3.5 t 3 600 / 12 000 / 18 000. Vehicle over 3.5 t, tariff 2: 8 350 / 24 000 / 42 000. Vehicle over 3.5 t, tariff 1: weekly 18 000 only.
* **Unconfirmed amounts are not sold.** Tariff 1 daily (the overwritten 5 963) and tariff 1 monthly (38 000 or 32 000) are left empty on purpose. The buy form shows "Price to be confirmed", and the server refuses with "The price for this period is not confirmed yet" and creates no order. Neither figure appears as a payable price anywhere. Tariff 1 and tariff 2 are named only « tarif 1 » / « tarif 2 »; no meaning is invented for them.
* **Staff can fill the gaps later:** Admin › Tariffs has separate Daily, Weekly and Monthly fields. A change goes through the existing maker-checker approval, and is applied when a second person approves. Existing tickets are never rewritten.
* **Custom period removed** from the form, the URL state, the server schema and the public pages. Only Daily, Weekly and Monthly remain.
* **Products outside the table** (motorcycle, bus, truck parking, company, maritime experts, stevedoring) are kept. They have no weekly or monthly price, so those periods are not offered ("Sold for one day only") and the server refuses them. Parking and bus bands are unchanged and are never multiplied.
* **Validity:** daily until midnight (Africa/Douala) of the selected day; weekly 7 days and monthly 30 days, each until the midnight ending the last day. Vehicle passes for these tariffs use the new entry mode `period`: any number of entries and exits, never consumed on exit. Truck parking sessions are unchanged.
* **Public /tariffs:** access rows have the columns Journaliers / Hebdomadaires / Mensuels (Daily / Weekly / Monthly); unconfirmed cells read "To be confirmed" / "À confirmer".
* Tests: `src/lib/pad/pricing.test.ts` (migration through PGLite, all amounts above, tariff 1 day and month refused, no ×7 or ×30, products without periods refused). 149/149 pass, typecheck clean. End-to-end on a throwaway server: every amount above was bought through the real purchase function, tariff 1 day and month, motorcycle, bus and parking week were refused, `custom` was rejected, and a weekly light-vehicle ticket went entry, exit, entry, exit, entry and stayed valid.
* Screenshots (360 px, new names): `tariffs-periods-360.png`, `tariffs-periods-fr-360.png`, `buy-periods-360.png`, `buy-vehicle-weekly-360.png`, `buy-vehicle-weekly-tariff1-360.png`, `buy-vehicle-monthly-tariff1-tbc-360.png`, `buy-person-weekly-360.png`.

### 7.11 Tariff 1 daily and monthly confirmed (6 Dec 2026, Africa/Douala)

* The owner resent the official grid and confirmed the remaining tariff 1 amounts. Migration `0012_tariff1_daily.sql` sets `ti_veh_heavy_t1` to daily 5 963 FCFA and monthly 38 000 FCFA. Weekly stays 18 000. A snapshot of the previous row is written to `tariff_history` (actor `migration 0012`). Issued tickets and orders are not touched. The starter catalog matches, so a fresh database has the same prices.
* **Prices stored (XAF, day / week / month):** Personal access 1 500 / 8 350 / 23 850. Vehicle up to 3.5 t 3 600 / 12 000 / 18 000. Vehicle over 3.5 t, tariff 1: 5 963 / 18 000 / 38 000. Vehicle over 3.5 t, tariff 2: 8 350 / 24 000 / 42 000. Each amount is stored on its own; nothing is added or multiplied from another period.
* The other monthly figure that appeared on the board (32 000) is not stored and is not sold. Tariff 1 and tariff 2 remain two separate choices, named only « tarif 1 » / « tarif 2 » (English tariff 1 / tariff 2). No loaded or empty sub-labels were added.
* Tariff 1 is fully buyable. "To be confirmed" / "À confirmer" / "Price to be confirmed" no longer appears for any of its three periods on the public /tariffs page, the buy form, the counter or company purchase (the server quote is the authority) or Admin › Tariffs. The generic "to be confirmed" wording stays in the form only for a period whose stored price is still empty, which is no longer the case for tariff 1.
* Tests: `src/lib/pad/pricing.test.ts` now expects tariff 1 daily 5 963, weekly 18 000 and monthly 38 000, refuses none of those periods, and still checks that 32 000 is never stored and that no period is daily × 7 or × 30. 148/148 pass, typecheck clean. On a throwaway server the real purchase function issued tariff 1 daily at 5 963 and tariff 1 monthly at 38 000 (weekly 18 000 also checked).
* Screenshots (360 px, new names): `tariffs-vehicle-periods-fr-360.png` (French /tariffs vehicle rows), `buy-vehicle-daily-tariff1-360.png` (tariff 1 daily at 5 963 FCFA), `buy-vehicle-monthly-tariff1-360.png` (tariff 1 monthly at 38 000 FCFA).

---

## 8. Change history (`git log`, every step a separate commit)
```
4a16ef1 Original state as received
fe87d44 Attacker test harness + baseline results
3cb68e2 Security: fix 11 attack findings
ec730b1 Access card v2, signed QR, /verify page and API
563bdbc / 881c356 / e25b806  Performance and UX for low-end phones
cc21060 Attack harness final run (16/16 safe)
3a69fdc Fix invisible active item in staff menu
0992486 Deploy: NITRO_PRESET override
5806d8b Brand notices removed (rights confirmed)
a7df524 Static presentation build (separate from the server)
5cd1160 Smobilpay S3P v2 client + signature-checking mock + tests
cb2069e Smobilpay payments, encrypted admin keys, mode switch, live gate rule, banners
a8b98ec Payments e2e (39 checks) + payment attacks C1–C4 (20/20 safe)
9768113 Production hardening: real-world copy, owner set-up, dev seed opt-in, .env.example
01f07fb Docs: production documentation, deployment checklist, README
1782735 Vehicle and truck access cards (own design, plate hero), migration 0008
53d9bb1 Vehicle details in metric: fleet form, 3.5 t tariff check, checkpoint vehicle box, tests
ada8bed Refresh-safe forms: step in the URL, drafts, pending payment resume, SW v4, sign-in return
e2ee96b SI thousands spacing for kg; refresh test update
572171e Hide the staff desk, fix session and buy-form delays, add optional accounts
2cab0b3 Verify staff desk, close social callbacks, and record test results
579a747 Lock down staff sign-up: Sign in only, admin-created accounts
1934f45 Require a chosen access date; do not prefill today
b1ba754 Show Valid, Not yet valid and Expired as card badges
7d77e4f Restore the full-width card status bar and add the Wouri prawn
6ef9c8b Place a facing pair of Wouri prawns on the access cards
7c5cf9d Docs: record Wouri prawn pair placement
faf986a Keep day passes valid until midnight and harden cards
5d53fdf Docs: record day-pass validity, card hardening and Other dropdowns
cee1464 Card design: official stamps, foil seal and holographic features
7515f27 Cards: remove drawn prawns, per-ticket validity wording, CLASS everywhere, admin card-signature upload
9407679 Gates: managed gates and checkpoints (A0-A3, B2 seeded), admin create/edit/deactivate, cards and agent screens read the list
a279145 Cards: class chip on the vehicle and truck photo band; signature media upload buttons
ec434e2 Docs: class chip on the photo band and signature media upload
afec572 Official period prices (daily/weekly/monthly), tariff 1 unconfirmed periods unsold, Custom removed, migration 0011
6fe91a8 Docs: official period price structure (section 7.10)
62314f7 Tariff 1 fully confirmed: daily 5 963, weekly 18 000, monthly 38 000 (migration 0012)
```

---

## 9. Background research
* **Security references:**
  * OWASP Top 10:2025 and OWASP ASVS 5.0.
  * Signed QR credentials as in the EU Digital COVID Certificate and ICAO VDS-NC.
  * A USENIX Security 2023 study showing that human verifiers trust the picture, so the **scanner** decides.
* **Users in Cameroon:**
  * 2G is nationwide; 3G/4G covers about 63–75% of the population (FAO/ITU, ITU 2025).
  * About 74% own a mobile phone but only about 51% a smartphone (Digital Virgo).
  * Mobile-money accounts reached 42.7% of adults in 2022 (World Bank Findex).
  * There were about 12.6 million internet users in 2025 (DataReportal).
* **Other ports:**
  * Nigeria NPA "Ètò" e-call-up: QR time slots, about 80% less Apapa gridlock.
  * Port Autonome de Lomé: digital entry tickets in May 2025, paid with mobile money, with access zone letters.
  * Kenya Ports Authority: paper pass (Form R13).

## 10. Known limits and roadmap
* SMS delivery of tickets and OTPs needs an SMS gateway contract. Today tickets are shown on screen, saved on the phone and recoverable.
* An offline verifier (an Ed25519 public-key QR signature) would let agents check cards with no network.
* Refunds of live payments are made in the Smobilpay portal and recorded through the refund approval workflow. There is no public refund API.
* An independent penetration test and a load test are recommended before peak traffic.
* The hidden staff prefix is obscurity on top of real authorisation; a guessed prefix still requires a staff account, MFA and (optionally) the IP allowlist. Probing `/{guess}/login` versus 404 is inherent once a URL is known; use a long random slug and rotate it if it leaks.
* Company bulk purchase today issues one payment per holder (linked by `bulk_id`), not a single shared debit. A true one-payment bulk is on the roadmap.

## 11. Sources
* Smobilpay / Maviance: see §3.6
* OWASP Top 10:2025: https://owasp.org/Top10/2025/ · OWASP ASVS 5.0: https://owasp.org/www-project-application-security-verification-standard/
* ICAO Doc 9303 / VDS-NC; EU Digital COVID Certificate specifications; USENIX Security 2023
* Alex Russell, "The Performance Inequality Gap, 2024": https://infrequently.org/2024/01/performance-inequality-gap-2024/
* DataReportal Digital 2026: Cameroon · ITU Facts and Figures 2025 · FAO Cameroon digital factsheet · Digital Virgo · World Bank Global Findex
* Nigerian Ports Authority Ètò · Port Autonome de Lomé digital tickets (May 2025) · Kenya Ports Authority Form R13

*The static presentation build (`npm run build:demo`, `demo/`) is a separate, browser-only copy for showing screens. It is not part of the production server and is not described in this document.*
