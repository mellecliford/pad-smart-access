# PAD Smart Access

Digital access tickets for the Port Autonome de Douala (Douala and Bonabéri). Visitors, drivers and companies pay with MTN MoMo or Orange Money through **Smobilpay**. They get a signed QR access card after the operator confirms the payment, and DPS agents verify it at the gate.

* **System documentation:** [`docs/REPORT.md`](docs/REPORT.md) (PDF: `docs/REPORT.pdf`)
* **Deployment and go-live checklist:** [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)
* **Configuration template:** [`.env.example`](.env.example)

```bash
npm ci
npm run dev                     # local development (embedded Postgres), http://localhost:8080
npm test                        # unit tests
npm run smobilpay:mock          # local Smobilpay S3P mock on :9099 for development
NITRO_PRESET=node-server npm run build && node .output/server/index.mjs   # production
```

Payments run in **Simulated** mode until the owner (super-administrator) enters the Smobilpay keys, passes the connection test and switches to **Live** in *Admin › Payments*. Switching needs MFA and typing "GO LIVE".

Built by eveOps Group.
