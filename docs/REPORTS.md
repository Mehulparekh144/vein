# Reports of problems

A person writes one line in Vein (Help → Report a Problem…) and clicks Send. After a crash, the next start asks one time. They need no account. A small server of the owner receives the report and makes an issue of it.

Vein does not have a key of GitHub, because everybody can read what is in an app.

## Where a report goes

`reports/worker.mjs` runs on Cloudflare Workers. It takes the text of the person, the log and one picture. It makes an issue in this repository, and everybody can read it. Vein says that before Send.

- The app "Vein Reports" on GitHub makes the issues, and it has only the right for issues. **Do not give it "Contents":** with that right, a stolen key can publish a release of Vein.
- So the pictures are not in GitHub. The server keeps them for 90 days, and the issue has a link.
- The text of a person is in a code block. It cannot name people, load pictures or make links.
- Limits: 3 reports in 60 seconds from one address, 5 from all, and 1.5 MB for one report. Cloudflare counts them for each of its locations, so the real numbers can be higher.
- The server writes down only its errors, without the report and without the address of the person.

## Set it up

The owner did this on 2026-12-30. It takes one key and two accounts: GitHub and Cloudflare (the free plan is enough).

1. [Make the app on GitHub](https://github.com/settings/apps/new?name=Vein+Reports&url=https://github.com/Mehulparekh144/vein&public=false&webhook_active=false&issues=write). The form is filled in. Click "Create GitHub App".
2. Write the "App ID" of that page in `reports/wrangler.jsonc`.
3. On the same page, click "Generate a private key". The browser downloads a `.pem` file.
4. Click "Install App", then "Only select repositories", then `vein`.
5. Make the place for the pictures, and write its id in `reports/wrangler.jsonc`. Wrangler asks one time for the Cloudflare account:

   ```bash
   cd reports && npx wrangler@4 kv namespace create PICTURES
   ```

6. Start the server:

   ```bash
   cd reports && npx wrangler@4 deploy
   ```

7. Give the key to the server: Cloudflare → Workers & Pages → `vein-reports` → Settings → Variables and Secrets → Add. The type is "Secret", the name is `APP_KEY`, and the value is all text of the file. Then delete the file.
8. Make the address `vein-reports.pages.dev`. It has no personal name in it. Make a Pages project `vein-reports` with a service binding `REPORTS` to the Worker `vein-reports`, and put `reports/pages/_worker.js` in it. The project passes each call to the server.
9. Send a report. The answer must be `201`, and the issue must be there:

   ```bash
   curl -s -o /dev/null -w '%{http_code}\n' -d '{"log":"A test"}' https://vein-reports.pages.dev
   ```

Vein sends to this address, see `native/mac/report.m`.

To stop all reports, delete the server: `npx wrangler@4 delete`. Vein then tells the person that the report was not sent.

## Test

`node tests/reports.mjs` runs the server with a false GitHub. `tests/e2e.mjs` sends a report from Vein to it.
