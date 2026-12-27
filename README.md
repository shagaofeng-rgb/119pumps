# Industrial pump website

Next.js App Router website for 119pumps. The English content and page structure are stored locally. Publish company information and contact details after business approval.

The local archive contains 2,241 routes: 2,073 pages with imported content and 168 linked pages whose source content was unavailable. Those 168 routes show a content placeholder. Images with the former identity or company certificates were replaced with neutral placeholders. The other language sites are outside this migration.

## Local run

The project requires Node.js 20.9 or newer and pnpm.

```bash
pnpm install
pnpm dev
```

Open `http://127.0.0.1:3000`. To test the production build, run `pnpm build` and `pnpm start`.

## Content

- `src/data/site.json`: imported page text, page templates, and local image paths.
- `src/data/interior.json`: structured content and original pagination for the redesigned inner pages. After editing the archive, regenerate it with `python3 scripts/build-interior-data.py` (requires `beautifulsoup4`) and commit the output.
- `public/assets`: local content images.
- `src/app/legacy.css` and `public/images`: existing home styles and assets.
- `src/components/interior`, `src/app/interior.css`, and `public/interior`: shared inner page templates, scoped styles, and assets.
- `public/hero`: new brand-neutral hero artwork.
- `src/components`: shared header, footer, hero, and page renderer.
- `src/config/identity.ts`: public contact details and server-side enquiry settings.
- `src/data/product-verification.json`: public title and verification status for the diesel end-suction pump at `/products/diesel-fire-pump/68.html`.

## Before public launch

Replace the brand placeholder, company-specific copy, certifications, contact details, and social links with approved information. The production canonical origin is `https://www.119pumps.com`, configured in `src/config/site.ts`. Confirm archived product specifications against model datasheets before using them for selection.

## Project enquiries

Set only approved public fields from `.env.example`. The contact page shows those channels whenever configured. The online form requires `INQUIRY_ENABLED=true`, a migrated database and a rate limit secret. Every successful submission is stored in the authenticated enquiry inbox.

1. Use a PostgreSQL database approved for 119pumps and run `pnpm admin:migrate`. Configure `ADMIN_DATABASE_URL` with a TLS-verified application connection. Set `INQUIRY_RATE_LIMIT_KEY` to a stable random secret of at least 32 characters.
2. To receive email notifications, verify a sender domain in Resend and set `INQUIRY_FROM_EMAIL`, `INQUIRY_RESEND_API_KEY` and the approved private `INQUIRY_RECIPIENT_EMAIL`. Optionally set a separate random secret of at least 32 characters in `INQUIRY_NOTIFICATION_RETRY_TOKEN` for retries.
3. Enable the form, redeploy and submit a controlled test enquiry. Use the reference to verify the record in the inbox and confirm delivery in the approved mailbox when email is configured.

The database keeps the enquiry reference and contact details. Record lookups use authenticated database access. The same normalized enquiry reuses its reference for 24 hours. New enquiries are limited to three per email address and eight per source IP in 15 minutes.

```sql
SELECT reference, created_at, product_name, notification_accepted_at,
       notification_provider_id, notification_last_error
FROM pump_inquiries
WHERE reference = 'INQ-REPLACE-WITH-REFERENCE';
```

Resend notification runs after the reference is returned. Its acceptance timestamp records provider acceptance. Verify delivery separately in the mailbox. Pending notifications can be retried by authorized operators through a JSON POST to `/api/inquiries/notifications` with `{"reference":"..."}` and the retry token as a Bearer credential. Retry after one minute and within 23 hours of the first attempt so retries share the provider idempotency key. For older pending records, check the provider activity by reference before following up.

## Administration

The management area starts at `/login`. It uses PostgreSQL for accounts, memberships, sessions, content, analytics and enquiries. Use a disposable database for development. Copy `.env.example` to `.env.local` and set `ADMIN_DATABASE_URL`, `ADMIN_AUTH_ORIGIN` and a random `ADMIN_AUTH_SECRET` of at least 32 characters. The authentication origin is the exact scheme, host and port used to open the login page.

```bash
pnpm admin:migrate
pnpm admin:import
pnpm dev
```

Use `pnpm admin:user <username> <email> [role] [site]` to provision an account or assign its site role. Pass the initial password through standard input. Accounts require an initial password of 12–128 characters. The default role is `site_admin` for the `119pumps` site. Password reset requires an approved sender in `ADMIN_RESET_MAIL_FROM` and `ADMIN_RESET_MAIL_API_KEY`.

Administrators use an authenticator by default. A Vercel production deployment can allow password-only sign-in for one unenrolled `site_admin` by setting the server-only `ADMIN_PASSWORD_ONLY_USER_ID` to that account's database ID. It applies only to the 119pumps site at its configured HTTPS origin. Both username and email resolve to the same account. To restore required enrollment, remove the setting and redeploy. Existing authenticators remain required. Run `node --test scripts/admin-mfa.test.mjs` to check the policy.

- `ADMIN_PUBLIC_CMS=true` publishes approved content snapshots to the website and Sitemap. The existing archive also remains available wherever there is no published change. A saved draft has no public URL until published. Existing paths are locked in the editor. Scheduling uses the selected site's IANA timezone.
- `ADMIN_PUBLIC_ANALYTICS=true` shows analytics preferences on the public website. Collection starts after consent and stops after withdrawal. The reports reflect consenting browsers. Set `ADMIN_ANALYTICS_RETENTION_DAYS` to the approved period and run `pnpm admin:retention` from the approved scheduler.
- Set `ADMIN_GOOGLE_CREDENTIALS` to the JSON for an approved Google service account. Grant it read access to the configured `ADMIN_GA4_PROPERTY` and/or `ADMIN_GSC_PROPERTY`. Enter the GA4 numeric ID or the Search Console property identifier. Sync in the Google Data or SEO views. Search Console inspection reports only the URLs queried. Rebuild after changing deployment settings.

Use `pnpm admin:test` against a disposable loopback deployment. Set `ADMIN_TEST_RUN=1`, `ADMIN_TEST_MAIL_LOG`, the local auth origin and its database URL. Start the test deployment with the public feature switches enabled and the `scripts/test-admin-mail.mjs` preload, with example.test addresses as sender and recipient. The test creates isolated accounts and records. Set `ADMIN_TEST_CHROME` to a local Chrome binary or use the Playwright Chromium installation. Review [the migration plan](MIGRATION_PLAN.md) before deployment.

## Google Search Console

The Search Console service account key stays in `.secrets/google-search-console.json`, which Git ignores. The account must have Full user or Owner access to the `sc-domain:119pumps.com` property. To check access or submit the public sitemap after the domain works:

```bash
node scripts/google-search-console.mjs --check
node scripts/google-search-console.mjs --submit
```

The site uses a sitemap for its product and article pages. Google's separate Indexing API is limited to eligible job posting and live video pages.
