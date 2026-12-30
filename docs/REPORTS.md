# Reports of problems

A person writes one line in Vein (Help → Report a Problem…) and clicks Send. After a crash, the next start asks one time. They need no account. A small server of the owner receives the report and makes an issue of it.

Vein does not have a key of GitHub, because everybody can read what is in an app.

## Where a report goes

`reports/worker.mjs` runs on Cloudflare Workers. It takes the text of the person, the log and one picture. It makes an issue in the private repository `vein-reports`.

- **Private**, because a log or a picture can show things that a person did not see before Send. Make an issue in this repository yourself when a problem is real.
- The app "Vein Reports" on GitHub makes the issues. It can write only in `vein-reports`. So a stolen key cannot change Vein.
- The text of a person is in a code block. It cannot name people, load pictures or make links.
- Limits: 3 reports in 60 seconds from one address, 20 from all, and 1.5 MB for one report. Cloudflare counts them for each of its locations, so the real numbers can be higher.
- The server writes down only its errors, without the report and without the address of the person.

## Set it up

Only the owner can do this. It takes one key and two accounts: GitHub and Cloudflare (the free plan is enough).

1. Make the repository:

   ```bash
   gh repo create Mehulparekh144/vein-reports --private --add-readme
   ```

2. [Make the app on GitHub](https://github.com/settings/apps/new?name=Vein+Reports&url=https://github.com/Mehulparekh144/vein&public=false&webhook_active=false&issues=write&contents=write). The form is filled in. Click "Create GitHub App".
3. Write the "App ID" of that page in `reports/wrangler.jsonc`.
4. On the same page, click "Generate a private key". The browser downloads a `.pem` file.
5. Click "Install App", then "Only select repositories", then `vein-reports`.
6. Start the server. Wrangler asks one time for the Cloudflare account:

   ```bash
   cd reports && npx wrangler@4 deploy
   ```

7. Give the key to the server. Then delete the file:

   ```bash
   cd reports && npx wrangler@4 secret put APP_KEY < ~/Downloads/NAME.private-key.pem
   ```

8. Send a report. The answer must be `201`, and the issue must be there:

   ```bash
   curl -s -o /dev/null -w '%{http_code}\n' -d '{"log":"A test"}' https://vein-reports.mehulparekh144.workers.dev
   ```

Vein sends to this address, see `native/mac/report.m`.

To stop all reports, delete the server: `npx wrangler@4 delete`. Vein then tells the person that the report was not sent.

## Test

`node tests/reports.mjs` runs the server with a false GitHub. `tests/e2e.mjs` sends a report from Vein to it.
