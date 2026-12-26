# Survivor cast pages

A static website for following *Survivor*. Each season has a page with the cast by starting tribe. Visitors rank players, write notes, track alliances, record each episode, export a picture, and share their list.

- **Live site:** <https://survivor.wsguede.com>
- **Preview of the newest pull request:** <https://survivor-dev.wsguede.com>

There is no framework, package manager, server code or database. The browser loads plain HTML, CSS and JavaScript.

## How it works

`index.html?season=51` is one template for every season. Without a season number it opens the current one. Scripts load in this order:

1. `seasons/index.js` lists all seasons.
2. `share-code.js` packs and unpacks shared lists.
3. `season.js` picks the season, loads `seasons/<number>/cast.js`, and builds the page.
4. `progress.js` holds the rules for episodes, places, tribes, wins and idols. It works on data only.
5. `rankings.js` runs the ranking list, notes and alliances.
6. `episodes.js` shows the Tribes and Episodes views, and marks the cast cards and tribes.
7. `export.js`, `qrcode.js` and `share.js` add PNG export, QR codes and sharing.

| Path | Purpose |
| --- | --- |
| `index.html` | Page template and all CSS |
| `seasons/<number>/` | `cast.js`, `images/`, `faces/` (small headshots), `thumbs.js` (headshots as text, for PNG export) |
| `tools/import-season.mjs` | Imports a season from the Survivor Wiki. Needs macOS. |
| `tools/build.mjs` | Copies the public files to `dist/` |
| `tools/release.mjs` | Creates the release for a build of `main` |
| `wrangler.jsonc` | Cloudflare settings for the live site and previews |
| `tests/` | Tests for the page, build, deploy settings and release notes |
| `qrcode.js` | Third-party library (MIT). Do not edit. |

## Rules that must stay true

- **Never lose a visitor's list.** It is saved only in their browser, under the key `survivor<number>`. Do not rename keys or player ids. New code must still read old saved data.
- **The ranking order is final after episode 1.** It is a prediction. Moving players works only while no episode has ended.
- **Ended episodes are locked.** Each one keeps its own copy of the notes and alliances. Later changes must not reach it. Only opening the last episode again may undo it.
- **Shared links are view only.** Opening one must never change the visitor's own list. Import asks before it replaces anything. Old links must keep working.
- **No spoilers.** Do not store or show results, placements, winners or later tribes in the season data. Visitors record these themselves, and they stay in their own saved list. List players from A to Z, because source tables use the order players left.
- **It must work from a file.** Opening `index.html` directly from disk must work, so do not use `fetch` for local files or JavaScript modules in the page.
- **Treat outside text as untrusted.** Shared links and imported data go into the page as text, never as HTML.
- **Stay out of search and AI indexes.** Keep the robots tag, `robots.txt` and the `X-Robots-Tag` header.
- **Keep it accessible.** Everything must work by keyboard and on a phone-sized screen.
- **This repository is public.** Never commit secrets or personal notes.

## Making a change

This project uses [GitHub flow](https://docs.github.com/en/get-started/using-github/github-flow). `main` is always deployable. Never commit or push to `main` directly. Make every change on a short-lived branch, in its own worktree, and merge it through a pull request.

1. Get the newest `main`.
   ```
   git fetch origin
   ```
2. Create a branch and worktree from it.
   ```
   git worktree add -b feat/short-name ../survivor-worktrees/short-name origin/main
   ```
3. Work only in that folder.
4. Write a test that fails.
5. Make the change.
6. Run all tests.
7. Commit the change.
8. Push the branch.
9. Open a pull request into `main`.
10. Check the change on the preview site.
11. After the merge, remove the worktree.
    ```
    git worktree remove ../survivor-worktrees/short-name
    ```

Agents must not merge a pull request unless the user asks for it.

### Tests

Write the failing test first, for features and for fixes. A test for a fix must reproduce the bug.

```
node --test
```

The page tests drive a real browser, Brave by default. Set `BROWSER` to use another Chromium browser. To test the built site, as GitHub does:

```
node tools/build.mjs
SITE_DIR=dist node --test
```

For visual changes, also look at the page at desktop and phone widths. Set `SHOTS=<folder>` to save screenshots during the tests.

### Commits

Use [Conventional Commits](https://www.conventionalcommits.org), scoped by layer: `type(layer): description`.

- **Types:** `feat`, `fix`, `refactor`, `docs`, `test`, `chore`
- **Layers:**

| Layer | Covers |
| --- | --- |
| `site` | `index.html`, page scripts, `robots.txt` |
| `data` | `seasons/` |
| `tools` | `tools/` |
| `ci` | `.github/`, `wrangler.jsonc` |
| `tests` | Test-only changes in `tests/` |
| `docs` | `AGENTS.md` and other documents |

Keep the subject under 50 characters, in lower case, with no period at the end. Use the body to say why. Put one logical change in each commit, with its tests. Add `!` before the colon for a breaking change, such as `feat(site)!: ...`.

Commit subjects become the release notes, so write them for someone who uses the site.

### Pull requests

- Name branches `type/short-description`.
- Give the pull request a title in the same format as a commit subject.
- Say why the change is needed, and how you checked it.
- Merge only when all checks pass.

## Builds and releases

`.github/workflows/deploy.yml` runs everything.

| Event | What happens |
| --- | --- |
| Pull request | Build, test, then deploy to the preview site |
| Push to `main` | Build, test, deploy to the live site, delete the preview, create a release |

- All pull requests share one preview, named `survivor-dev`, on the same Cloudflare Worker as the live site. It shows the newest build. A build of `main` deletes it, and it stays gone until a pull request is next built. To bring back the preview of another open pull request, run its workflow again.
- Preview and live site save lists separately, because they have different addresses.
- Releases use [CalVer](https://calver.org): `vYYYY.MM.DD.N`, where `N` counts the releases on that UTC day. Do not create tags by hand.
- The bottom of every page shows the version of its build: the release on the live site, or the pull request and commit on the preview. The build job picks it, and the release job reuses it.
- Deploys need the repository secrets `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`.

## Adding a season

1. Run the importer with the season number.
   ```
   node tools/import-season.mjs 52
   ```
2. If the wiki refuses the request, wait a few minutes.
3. If the cast was imported before its tribes were known, add `--force` to import it again.
4. Compare the cast with an official source.
5. Commit the result as `feat(data): add season 52 cast`.
