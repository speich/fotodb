# AGENTS.md — FotoDB

## Runtime / tooling

PHP and Composer are **not installed on the host** (ERITHACUS). They run inside the `frankenphp` Docker container (compose project in `~/Websites/frankenphp`, service `web-dev`).

Run PHP / Composer through the container:

```bash
docker exec frankenphp php -v
docker exec frankenphp sh -c 'cd /app/fotodb/website/library && composer ...'
docker exec frankenphp sh -c 'php -l /app/fotodb/website/scripts/php/controller/dbfunctions.php'
```

- Container path for this project: `/app/fotodb` (host `~/Websites` is mounted at `/app`).
- PHP version in the container: 8.5 (composer platform pinned to 8.5 in `website/library/composer.json`).
  When touching `composer.json` deps: `composer update --lock` fails on `roave/security-advisories` dev-latest (its 2026-07 lock pins php 8.5.14 as forbidden until the next advisory refresh); refresh it with `composer update --lock --ignore-platform-reqs`, then `composer validate` passes.
- Composer cache/home are in `/tmp` inside the container; auth file read-only from `~/Websites/frankenphp/secrets/auth.json`.
- App is served by Caddy/FrankenPHP at `https://fotodb.test/dbprivate/default.php` (Caddyfile in `~/Websites/frankenphp`, `tls internal`, published on `127.0.0.111:443`).
- `php_server` already splits URIs on `.php` into script + `PATH_INFO` (no Caddy config change needed, no `PATH_INFO` env var):
  `https://fotodb.test/dbprivate/dbfunctions.php/images/12` → `SCRIPT_NAME=/dbprivate/dbfunctions.php`, `PATH_INFO=/images/12` (`$_SERVER['PATH_INFO']`). REST resources are therefore plain path segments after the script name: `/images/12`, `/keywords`, `/publish?folder=...`.
- Pull `PATH_INFO` with `$ctrl->getResource()` or `$_SERVER['PATH_INFO']`; test with `curl -sk --resolve fotodb.test:443:127.0.0.111 https://fotodb.test/...`.
- Database: SQLite file `website/example.sqlite`; no MariaDB needed for this app.
- Do not try to run `php` or `composer` on the host directly.

- Node/Bun are **not installed on the host** either. Bun runs in the `assets` container (`oven/bun:alpine`, same compose project, `~/Websites` mounted at `/app`).
  Use it to syntax-check JS (there is no host `node`):

  ```bash
  docker exec assets bun build --no-bundle /app/fotodb/website/scripts/js/FotoDb.js
  ```

## Tests

Browser tests are in `tests/`. They run on the host and need `python3`, `chromium` and `chromedriver`, but no packages:

```bash
python3 tests/run.py               # all tests, about 10 seconds
python3 tests/run.py hash species  # only tests whose name contains one of the words
```

The export to the website has its own test, which runs in the container with a temporary database:

```bash
docker exec frankenphp php /app/fotodb/tests/export.php
```

- Run the export test after changing `Exporter.php` or adding a table with image data. Photos of persons are private, nothing of them may be published.
- Run the browser tests after changing JS, `default.php` or the CSS, and add a test for each fixed bug.
- They never change the database: `tests/stub.js` records all writes instead of sending them. The images are made up (`tests/fixtures.py`), do not use real ones, they change.

## Modernization plan

See `.junie/plans/fotodb-modernization.md`.

## Code style

- Always add JSDoc and PHPDoc comments to classes and methods

- use only one return per method (but only if nested ifs can also be avoided)

- use verbs for method names and adjectives for properties

### Naming

| What | Style | Example |
|---|---|---|
| JS/PHP classes | UpperCamelCase | `ExifPanel` |
| JS/PHP properties and methods | lowerCamelCase | `readDate()` |
| CSS classes, element ids | kebab-case | `exif-section`, `image-preview` |
| `data-` attributes | kebab-case | `data-sex-id` (in JS `dataset.sexId`) |
| `name` of form fields saved to the database | same as the key in the JSON document and the database column | `ImgTitle` |

- Name ids and classes after their purpose, not their type or position (`save-button`, not `FncSaveImg` or `Right1`), and do not abbreviate.
- Style with classes, never with ids. Only set an id if a label, a link or the JS needs it.
- Read and write the form fields by name with `DbForm.getField()`, not by id.

