// workers.dev has the name of the account in each address, and pages.dev does not. This passes each call to the server in worker.mjs.
export default { fetch: (request, env) => env.REPORTS.fetch(request) };
