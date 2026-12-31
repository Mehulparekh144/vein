# Guardrails for the repository

What protects `main`, the releases and the people who help. Last change: 2026-12-30.

## Rules on GitHub

Settings → Rules → Rulesets. Nobody is an exception, also not the owner. This stops accidents, also from an AI agent that works with the owner's account.

| Where | Rule |
|---|---|
| `main` | Changes only through a pull request. The check `all` is green, and all comments are resolved. No force push, no deletion. |
| `shots` (the pictures of the pull requests) | No force push, no deletion |
| Tags `v*` | No change, no deletion |

- **In an emergency:** set the rule to "Disabled", repair, and set it back to "Active".
- **No approval is necessary.** GitHub does not let you approve your own pull request, and Vein has one maintainer. When a second one comes, set "Required approvals" to 1 and turn on "Require review from Code Owners". `.github/CODEOWNERS` is ready.
- **A stack of pull requests** works: the check runs for each one, also when its base is not `main`. GitHub deletes a branch after its merge and gives the next pull request the base `main`.

## Tests on GitHub

`.github/workflows/check.yml` runs for each pull request and for each change of `main`. The job `all` is green only when all other jobs are.

- It builds Vein on a new Mac and runs the unit tests, `site.mjs`, `reports.mjs`, `crx.mjs`, `e2e.mjs`, `features.mjs` and `release.mjs`. The other tests with a window failed there on 2026-12-30, so run them on your Mac.
- The workflow can only read the repository, and there are no secrets. The code of a stranger runs on a machine that GitHub deletes after it, and only after the owner presses "Approve and run".
- Do not use `pull_request_target`. It gives the code of a stranger the rights of the repository.
- Only actions of GitHub are possible, and only with the full commit number. Dependabot sends new numbers one time a month.
- The release is built on the owner's Mac, so GitHub has no key to publish Vein.

## Security settings

| Setting | State |
|---|---|
| Release immutability: nobody can replace `Vein.dmg` after a release. For releases after 1.1.1. | on |
| Private reports of security problems, see [SECURITY.md](../SECURITY.md) | on |
| Search for secrets, and block a push that has one | on |
| Warnings for dependencies | on |
| Rights of a workflow | read |

## What the owner does

- Use a passkey or a security key for the GitHub account. The account can turn off all rules above.
- Look at the apps and tokens with access from time to time: Settings → Applications.
- Never merge a change to `.github/`, `tools/` or `package.blood` without reading each line. These files run on the Mac of the owner and on GitHub.

## Later

- One approval, when a second maintainer comes.
- A signature of Apple. Then macOS does not block the first start.
- Signed commits.

## Where it comes from

On 2026-12-30, the public rules of uv, Biome, Electron, Ghostty, Helix, jj, OpenSSF Scorecard, Svelte, Zed and Zen Browser (`gh api repos/OWNER/NAME/rulesets`). All ten protect the main branch. At least eight want a pull request, block force pushes and want green tests. Six protect the tags.

GitHub documents: [rules](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets), [secure use of Actions](https://docs.github.com/en/actions/reference/security/secure-use), [`pull_request_target`](https://docs.github.com/en/actions/reference/security/securely-using-pull_request_target), [immutable releases](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases).
