# Herath SuperPOS Frontend

This repository owns the Angular app, its generated API types and browser tests. The Go API and PostgreSQL setup live in the separate backend repository.

## Build and run

Use Node.js 22.20.0 and npm 10.9.3. From the frontend repository, run these commands in PowerShell.

```powershell
npm.cmd ci
npm.cmd run typecheck
npm.cmd run build
```

The production build writes static files to `dist/superpos/browser`. To run locally, bootstrap an administrator on an empty database and start the Go API with the backend's `start-backend.ps1` helper. It applies pending migrations. Then run `npm.cmd start` in the frontend and open the sign-in page. In production, serve Angular and the API on the same HTTPS origin and serve the Angular index for direct visits to protected browser routes. [Local sign-in](http://localhost:4200/login)

For a different loopback address or port, set `SUPERPOS_APP_ORIGIN` to the exact browser origin and `SUPERPOS_ALLOW_LOCAL_HTTP=1` in the backend launch environment. Restart the backend after changing the origin. Restart the Angular development server after changes to the workspace asset or proxy configuration.

On **Account**, edit your name, contact details or preferred language and save. Changing contact details or your password requires the current password. The display language can be previewed without saving account changes. Appearance follows the system by default and can be set to Graphite or Pearl on this browser. Signing out ends the current session. Changing the password ends the previous sessions and leaves the current browser signed in with a fresh session.

In **Field settings**, search by label or key, review affected pages, then save. **Reset fields** prepares a draft with every switch on. Confirm the reset and save the draft to apply it. If another administrator has saved changes, compare the latest values with your draft. Use **Use latest and keep my edits** to review and submit against the current revision. In **Store languages**, keep at least one language enabled and select an enabled default. An account with a disabled saved language sees the store default until the saved language is available again or the administrator chooses a new preference.

In **Suppliers**, search, filter by status, open details, or add a supplier with a personal or company name. Review the warning before saving a separate record with matching company and contact information. Open a supplier's details to deactivate or reactivate it. If both name fields are hidden, use the link to **Field settings** to restore at least one before adding a supplier.

In **Products**, scan or type a SKU or barcode, or search by a product name in any of its saved languages. Filter by category, brand, product status or stock status. Open **Product details** to see the billing price and available stock. Use **New product** or **Edit product** to manage names, descriptions, codes, pricing, the preferred supplier and a product photo. A new product starts inactive with zero stock. Activate it in the editor when it is ready.

In **Categories and brands**, add or rename an entry. Use **Reassign products** to preview how many products will move to the selected replacement. A referenced entry can be deleted after those products move.

Enter a default brand name and add Sinhala and Tamil names if available. The brand directory and product selectors accept searches in all three languages. The selected display language takes precedence, followed by the store default and the first available name.

In **Storage locations**, enter the English, Sinhala and Tamil names from any display language. Add at least one name. The directory, receiving picker and receipt detail use the selected display language when a matching name is available.

## Contract and browser checks

Check out the backend as a sibling named `be`. From `fe`, run the contract checks and verify the generated types.

```powershell
npm.cmd run generate:api -- --check
npm.cmd test
```

After an approved contract change, run `npm.cmd run generate:api` to update the types. Run `npm.cmd run test:workbook` when the original Fields workbook is available in the backend's local `docs/superpos/source/` folder.

Run `npx.cmd playwright install chromium` once to install the test browser. Use a fresh disposable database with migrations through 00005, a temporary product image directory and two synthetic administrators with the same temporary passphrase. Supply that passphrase through `SUPERPOS_E2E_PASSWORD`. The identity and administration tests use `m02.browser` by default or `SUPERPOS_E2E_USERNAME`. The catalogue tests use `m04.browser` by default or `SUPERPOS_E2E_CATALOGUE_USERNAME` so the suites exercise their own per-account sign-in limits. Browser tests run serially because they share the store configuration. With only the readiness check in scope, run `npm.cmd run test:browser -- readiness.spec.ts`.

To use an installed Chromium-based browser, set `SUPERPOS_CHROMIUM_PATH`. For parallel local environments, set `SUPERPOS_BROWSER_PORT` and `SUPERPOS_API_TARGET`, and configure Go's `SUPERPOS_APP_ORIGIN` to match the browser origin. The defaults are browser port `4200` and API target `http://127.0.0.1:8080`.
