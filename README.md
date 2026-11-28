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

Set only approved public fields from `.env.example`. The contact page shows those channels whenever configured. The online form requires `INQUIRY_ENABLED=true` and a complete server configuration. Keep it disabled until the database and mail setup have been verified.

1. Use a PostgreSQL database approved for 119pumps. Apply `db/inquiries.sql` to that database. Configure `INQUIRY_DATABASE_URL` with a TLS-verified connection in production. The application role needs SELECT, INSERT and UPDATE on `pump_inquiries`.
2. Verify a sender domain in Resend and set `INQUIRY_FROM_EMAIL`, `INQUIRY_RESEND_API_KEY` and the approved private `INQUIRY_RECIPIENT_EMAIL` in the deployment. Set `INQUIRY_RATE_LIMIT_KEY` to a stable random secret of at least 32 characters. Optionally set a separate random secret of at least 32 characters in `INQUIRY_NOTIFICATION_RETRY_TOKEN`.
3. Enable the form, redeploy and submit a controlled test enquiry. Use the reference to verify the record and confirm receipt in the approved mailbox.

The database keeps the enquiry reference and contact details. Record lookups use authenticated database access. The same normalized enquiry reuses its reference for 24 hours. New enquiries are limited to three per email address and eight per source IP in 15 minutes.

```sql
SELECT reference, created_at, product_name, notification_accepted_at,
       notification_provider_id, notification_last_error
FROM pump_inquiries
WHERE reference = 'INQ-REPLACE-WITH-REFERENCE';
```

Resend notification runs after the reference is returned. Its acceptance timestamp records provider acceptance. Verify delivery separately in the mailbox. Pending notifications can be retried by authorized operators through a JSON POST to `/api/inquiries/notifications` with `{"reference":"..."}` and the retry token as a Bearer credential. Retry after one minute and within 23 hours of the first attempt so retries share the provider idempotency key. For older pending records, check the provider activity by reference before following up.

## Google Search Console

The Search Console service account key stays in `.secrets/google-search-console.json`, which Git ignores. The account must have Full user or Owner access to the `sc-domain:119pumps.com` property. To check access or submit the public sitemap after the domain works:

```bash
node scripts/google-search-console.mjs --check
node scripts/google-search-console.mjs --submit
```

The site uses a sitemap for its product and article pages. Google's separate Indexing API is limited to eligible job posting and live video pages.
