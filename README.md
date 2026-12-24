# Herath SuperPOS Frontend

This repository owns the Angular app, its generated API types and browser tests. The Go API and PostgreSQL setup live in the separate backend repository.

## Build and run

Use Node.js 22.20.0 and npm 10.9.3. From the frontend repository, run these commands in PowerShell.

```powershell
npm.cmd ci
npm.cmd run typecheck
npm.cmd run build
```

The production build writes static files to `dist/superpos/browser`. To run locally, bootstrap an administrator and start the Go API using the backend README, then run `npm.cmd start` in the frontend. Open the [sign-in page](http://127.0.0.1:4200/login). In production, serve Angular and the API on the same HTTPS origin and serve the Angular index for direct visits to `/login` and `/account`.

If you use `http://localhost:4200` in the browser, set `SUPERPOS_APP_ORIGIN=http://localhost:4200` and `SUPERPOS_ALLOW_LOCAL_HTTP=1` in the backend launch environment. Restart the Angular development server after changes to the workspace asset or proxy configuration.

On **Account**, edit your name, contact details or preferred language and save. Changing contact details or your password requires the current password. The display language can be previewed without saving account changes. Appearance follows the system by default and can be set to Graphite or Pearl on this browser. Signing out ends the current session. Changing the password ends the previous sessions and leaves the current browser signed in with a fresh session.

## Contract and browser checks

Check out the backend as a sibling named `be`. From `fe`, run the contract checks and verify the generated types.

```powershell
npm.cmd run generate:api -- --check
npm.cmd test
```

After an approved contract change, run `npm.cmd run generate:api` to update the types. Run `npm.cmd run test:workbook` when the original Fields workbook is available in the backend's local `docs/superpos/source/` folder.

Run `npx.cmd playwright install chromium` once to install the test browser. Before running `npm.cmd run test:browser`, provision a synthetic named administrator on an isolated backend. Supply its passphrase from your local test secret store through `SUPERPOS_E2E_PASSWORD`. The suite uses `m02.browser` by default or the value of `SUPERPOS_E2E_USERNAME`. The test changes that account's saved language. With only the readiness check in scope, run `npm.cmd run test:browser -- readiness.spec.ts`.

To use an installed Chromium-based browser, set `SUPERPOS_CHROMIUM_PATH`. For parallel local environments, set `SUPERPOS_BROWSER_PORT` and `SUPERPOS_API_TARGET`, and configure Go's `SUPERPOS_APP_ORIGIN` to match the browser origin. The defaults are browser port `4200` and API target `http://127.0.0.1:8080`.
