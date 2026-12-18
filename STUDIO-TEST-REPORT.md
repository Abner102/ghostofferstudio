# Ghost Offers Studio local verification

The tests ran against this working tree with Node 22.19.0 on Windows, an isolated PostgreSQL-compatible PGlite database and headless Edge. The browser used the production client build with requests redirected to the local test API. Third-party services used fixtures. No production migrations, charges, payouts, mail deliveries or deployments were performed.

## Results

| Check | Result | Coverage |
| --- | --- | --- |
| Existing API integration suite | 164 passed, 0 failed | Registration, onboarding, memberships, payments, training, access control, CMS, scheduling, campaigns, notifications, OAuth and push |
| Document workers | 4 passed | DOCX, XLSX, PDF and plain text extraction |
| Syntax and build | Passed | 76 server and root scripts, 58 client files, Vite production build |
| Agent repository and memory | Passed | Archive validation, version changes, rollback, source privacy, onboarding, indexing, search, restart, deletion and account isolation |
| Workspace and MCP | Passed | OAuth scopes, consent, revocation, independent and bundled access, model fallback, ledger, top-ups, exhaustion and task cancellation |
| Payments and plans | Passed | Price changes, tax, annual terms, verified purchase, duplicate prevention, add-ons, upgrades, downgrades, cancellation, signed refund callbacks, separate USD and NGN reporting and expiry |
| Main Admin | Passed | Single-use invitations and email codes, all 25 permission views, support reply, role changes, session revocation, denied actions and audit entries |
| Browser | Passed | Super Admin, mobile operations and customer pages, calendar and countdown, tablet player, simulated playback status and removal |
| Migration replay | Passed | Existing agent data remained accessible after rerunning migrations and restarting the API |

### Changes checked during the run

The advisor now groups paid Studio and agent receipts by currency. A regression test inserts and reverses a USD receipt and verifies the NGN total stays unchanged. The payment test rejects a forged signature and processes a valid repeated callback by transaction ID. Additional checks cover an add-on purchase, duplicate checkout, MCP inclusion and loss of access after an upgrade, and promotion and demotion of an existing customer.

The production build and browser checks ran before the final server-only revenue correction. The Studio backend suite ran again after that correction. The integration, document and Studio scripts ran separately.

### Scope and limits

The browser tests use selected workflows and screen sizes. Checking every source file for syntax does not exercise every code path. The tests deliberately simulate unavailable providers, invalid payments, blocked actions and exhausted credits. Expected error logs from those scenarios are checked through the resulting API responses.

Use staging for actual ChatGPT OAuth discovery and tool calls, live model costs, OAuth consent with multiple real accounts, Resend delivery, Paystack test-mode checkout and callbacks, YouTube embedding and verification of live status. The dashboard falls back to Available if the player supplies no reliable live signal. Production-scale load, real database restore and penetration testing remain unverified. See [Studio setup](AGENT-STUDIO.md).

## Repeat locally

Use locked dependencies including development dependencies and an installed Edge browser. Run these commands in PowerShell from the repository root.

```powershell
npm.cmd --prefix client run build
$env:BRAIN_BROWSER = '1'
npm.cmd --prefix server test
Remove-Item Env:BRAIN_BROWSER
git diff --check
```

The server test command runs the integration suite, extraction tests and Studio suite in sequence. The browser portion is optional when BRAIN_BROWSER is unset. Run one copy at a time because the isolated database servers use fixed local ports.

## Terms and affiliate brief

The inspected source has marketing copy about affiliates. There are no policy-version, acceptance, referral, commission or payout workflows available to execute. The tests above verify the shared authentication, plan, payment and permission infrastructure only. Affiliate registration, email verification, approval, attribution, commission, withdrawal, fraud and policy-change acceptance tests remain blocked on implementation.

### Proposed implementation and test order

1. Extend the existing PostgreSQL migration with versioned policy records and immutable acceptance records keyed to the existing user and policy version. Test publication, archiving, required acceptance and explicit reacceptance after a material change.
2. Add affiliate profiles linked to users, verification challenges, approval state and unique referral codes. Require verified email, current affiliate terms and approval before activation. Test suspended and unapproved accounts.
3. Record eligible visits and bind the last eligible attribution to the customer at registration. Test the configured attribution window, cookie tampering, self-referrals, repeated attribution attempts and checkout continuity.
4. Attach versioned rules to plan codes and eligible add-ons. Create commission entries from verified payments on the server, with a unique payout basis for each transaction. Test first payment, renewal limits, concurrent webhook retries, refunds and disputes across currencies. Preserve the exact rule applied to each entry.
5. Reserve available earnings in a transaction when a withdrawal is requested. Separate review, approval and confirmed payout. Test simultaneous withdrawal requests, insufficient funds, failed payouts, suspension, audit history and duplicate provider events.
6. Add the affiliate dashboard, marketing materials, analytics and individual Main Admin grants. Test all new endpoints with no grants, each grant alone and another affiliate’s account. Keep financial controls disabled by default.
