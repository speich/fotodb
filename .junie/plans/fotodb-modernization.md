# FotoDB modernization plan

Modernize the FotoDB client and server:
- replace Dojo/Dijit with plain JavaScript and CSS
- replace XML data exchange with JSON
- replace the `Fnc` query-string action dispatch with REST verbs (GET/POST/PUT/DELETE) and resources, routed with FastRoute
- stop inserting an image into the database when it is selected in the FileExplorer; only `save` inserts or updates

## Current state

- Entry point: `website/dbprivate/default.php` (hardcoded Dojo CSS/JS, `dojoConfig`, `require(['fotodb/FotoDb'])`).
- Client: `website/scripts/js/FotoDb.js` (980 lines, Dojo `declare`, dijit `ComboBox`, `FilteringSelect`, `BorderContainer`, `ContentPane`, `TabContainer`, `dojox/data/QueryReadStore`, `dojo/store/JsonRest`, `dojo/request/xhr`), `DbForm.js` (450 lines, builds/reads an XML DOM for the form: `SaveXml`/`Fill`), `GoogleMap.js`, `GeonamesGeocoder.js` (already `fetch`+JSON), `class_xmlhttp.js` (hand-rolled XHR), `class_explorer.js`, `class_tools.js` (incl. `EncodeHtml`/`DecodeHtml`), `class_list.js`, `class_splitter.js`, `class_tabnav.js`, `class_fieldfilter.js` (unused), `Selection.js` (stub).
- Server: `website/scripts/php/controller/dbfunctions.php` dispatches on `Fnc=Insert|Edit|UpdateAll|Del|FldLoadData|publish|republish|UpdateExif|search`; `class/Database/Database.php` (1133 lines) builds XML strings in `insert()`/`edit()` and parses XML with `DOMDocument` in `updateAll()`; `class/FileExplorer.php` renders an HTML table; `class/ExifService.php` + `controller/service-exif.php` return an HTML table; `controller/explorer.php` reads a directory and calls `render()`.
- Vendor: `website/library/composer.json` (PSR-4 `PhotoDatabase\` -> `../scripts/php/class`, `WebsiteTemplate\` -> vendor), `WebsiteTemplate\Controller` already exposes `getMethod()` and `getResource()` (segments from `PATH_INFO`); `Header` sets `Content-Type: application/json`; `Error` collects PHP errors and `Controller::printHeader()/printBody()` send 200/201/404/500 depending on state. No `.htaccess` in the project - routing works on the `.php` script path via `PATH_INFO` (e.g. `dbfunctions.php/images/12`).

## Target architecture

### Routing (FastRoute)

Add `nikic/fast-route` (^1.3) via composer in `website/library`. Dispatch inside `controller/dbfunctions.php` using `FastRoute\simpleDispatcher` over the route list below, against `$_SERVER['PATH_INFO']` (default `/`). Handle `Dispatcher::NOT_FOUND` (404 via `$ctrl->notFound = true`), `Dispatcher::METHOD_NOT_ALLOWED` (405 + `Allow` header) and `Dispatcher::FOUND` (call handler with `$route[1]`).

| Old (`Fnc`) | New method + URI | Request body | Response |
|---|---|---|---|
| `POST ?Fnc=Insert&Img=` | `POST /images` | `{"src":"/dbprivate/images/us002/x.jpg","doc":{...}}` | applied document (see JSON shape) |
| `POST ?Fnc=Edit&ImgId=` | `GET /images/{id:\d+}` | - | document |
| `POST ?Fnc=UpdateAll&XmlData=` | `PUT /images/{id:\d+}` | document | document |
| `POST ?Fnc=Del&ImgId=&DeleteFile=true` | `DELETE /images/{id:\d+}?file=1` | - | `{"deleted":12,"file":true}` |
| `POST ?Fnc=UpdateExif&ImgId=` | `PUT /images/{id:\d+}/exif` | - | `{"updated":true}` |
| `GET ?Fnc=search&q=` | `GET /images?q=...` | - | `{items:[...]}` (stub until implemented) |
| `POST ?Fnc=FldLoadData&FldName=Location&CountryId=` | `GET /locations?country=4` | - | `[{Id,Name}]` |
| `POST ?Fnc=FldLoadData&FldName=KeywordName&NameDe=&start&count` | `GET /keywords?q=...&start&count` | - | `[{Id,NameDe}]` |
| `POST ?Fnc=FldLoadData&FldName=ScientificName&Val=&ColName=&start&count` | `GET /species?q=...&col=NameDe&start&count` | - | `[{Id,NameDe,NameEn,NameLa,ThemeId}]` |
| `GET ?Fnc=publish` | `GET /publish` | - | HTML text (unchanged) |
| `GET ?Fnc=republish&ImgFolder=` | `GET /publish?folder=...` | - | HTML text (unchanged) |
| `GET explorer.php?Dir=&Filter=&Type=` | `GET explorer.php?dir=&filter=&type=` (or routed `/explorer/{dir:.*}`) | - | JSON directory listing |
| `GET service-exif.php?img=` | `GET service-exif.php?img=` | - | JSON exif array |

Note: the existing `GET ?Fnc=search` is unused (its result is only `var_dump`ed in `index.php`), so `GET /images?q=` stays a stub for now.

### JSON document shape (replaces `<HtmlFormData>`)

```json
{
  "Image": {"Id": 12, "ImgFolder": "us002", "ImgName": "us002-092.jpg", "ImgTitle": "...", "Public": 1, "...": "every Images column"},
  "Themes": [{"Id": 3}],
  "Keywords": [{"Id": 7, "NameDe": "Flug"}],
  "ScientificNames": [{"Id": 42, "NameDe": "...", "NameEn": "...", "NameLa": "...", "SexId": 1, "SexText": "..."}],
  "Locations": {"CountryId": "4", "items": [{"Id": 9, "Name": "..."}]}
}
```

- `Database::insert()` and `edit()` build and return this array (dates formatted as `d.m.Y H:i:s` exactly as today, except `ImgDateManual`) instead of XML strings.
- `Database::updateAll(string $json)` decodes JSON; the `SET col = :Val$count` SQL keeps the same `*Date*` -> `strtotime` mapping, and only accepts known `Images` columns (whitelist) so the submitted keys cannot inject arbitrary column names.
- Return the applied document from `PUT /images/{id}` too, so the client can show new location/keyword IDs after save.

### Select vs. save (no insert on selection)

- `FileExplorer` JSON gives per file `{Name, Type: "File"|"Dir", Path, Size, img: {Id or null, ImgTitle}, state: "done"|"open"|"missing"}`. Missing rows (DB record, file gone) stay listed with their ID and are deletable, not re-insertable.
- Client `FotoDb.SetImg(img)` -> `loadImage(img)`; no network write on click. State: `this.current = {media: img, id: img.id || null, dirty: false}`.
  - No `img.id` -> blank document `{Image:{Id:null,...}, Themes:[], Keywords:[], ScientificNames:[], Locations:{CountryId:"",items:[]}}`, form reset, place image, EXIF pane loaded (`service-exif.php?img=` reads the file from disk, works for unsaved images). Row styled as "new/unsaved".
  - Has `img.id` -> `GET dbfunctions.php/images/{id}` -> `Fill(doc)`.
- `DbForm.SaveAll()`:
  - if no current image -> `alert('Select an image first.')`.
  - no id -> `POST /images` with `{src, doc}`; PHP `insert($src, $doc)` does `BEGIN; INSERT Images(ImgFolder,ImgName,DateAdded,LastChange) -> $imgId; handleExif($imgId,$src); applyDoc($imgId,$doc); COMMIT;` and returns the applied document with the new Id. JS sets `img.id`, upgrades the row to `MarkDone`, `history.pushState('#'+id)`, clears `dirty`.
  - has id -> `PUT /images/{id}` with the document.
  - The client (not the server) decides insert vs. update, based on `current.id`.
- Deleting an unsaved row is client-only: no network call, just remove the row and clear the selection.
- `Database::insert()` splits into `insertImage($src): int` + `applyDoc($imgId, $doc)`, the latter shared with `updateAll()`.
- This also fixes an existing bug: clicking a "missing" row (file deleted, DB record still exists) used to call `editImage()` and `SELECT ... WHERE Id = :ImgId` returned `false` for `foreach ($stmt->fetch())`.

### Plain JS/CSS client

- Rewrite `FotoDb.js` and `DbForm.js` as plain classes using `fetch`, `querySelector`, native events; `SaveJson()`/`Fill(json)` replace the XML DOM code.
- Layout: `BorderContainer`/`ContentPane` splitter regions -> CSS flex/grid; `TabContainer` tabs (image/location) -> plain tab list + panels (`class_tabnav.js`, `class_splitter.js` reworked).
- `ComboBox`/`FilteringSelect` (keyword + 3 species fields) -> native `<input>` + `<datalist>` or a small custom dropdown fed by `GET /keywords` and `GET /species`; same enter-key behavior.
- Explorer table and EXIF table rendering move from `FileExplorer::render()`/`ExifService::render()` into JS; server returns arrays only.
- Map/geocoder modules (`GoogleMap.js`, `GeonamesGeocoder.js`) keep their logic, drop `define`/`declare`; `dojoConfig.gmapsApiKey` -> plain global `window.fotodb = {gmapsApiKey: key}`.
- CSS: keep `application.css`, `explorer.css`, `form.css`; absorb the small piece of `tundra.css`/`dojo.css` used (inputs, buttons); remove the `tundra` class from `<body>` and the Dojo `<link>`/`<script>` tags and `dojoConfig` block from `default.php`.
- Remove Dojo files: `website/library/dojo`, `website/library/node_modules`, the `dojo/dijit/dojox` deps and build scripts in `website/library/package.json`.

## Steps

1. **Dependencies**: add `"nikic/fast-route": "^1.3"` to `website/library/composer.json` and run `composer require nikic/fast-route` in `website/library`. Verify `FastRoute\simpleDispatcher` is autoloadable.
2. **FastRoute dispatch** in `controller/dbfunctions.php`: replace the `switch ($data->Fnc)` with `simpleDispatcher` + route handlers per the table; JSON body via `json_decode(file_get_contents('php://input'), true)` for POST/PUT, query params for GET/DELETE. Remove the `Fnc` branches.
3. **Server JSON**: `Database::insertImage()` + `applyDoc()` + `edit()` returning arrays (json_encode in the controller), `updateAll(string $json)` from `json_decode`; `loadData()` split into `loadLocations()/loadKeywords()/loadSpecies()`; `FileExplorer::toArray()` for JSON; `ExifService::toArray()` (keep `render()` temporarily or remove); `controller/explorer.php` and `controller/service-exif.php` return JSON.
4. **Client rewrite**: `FotoDb.js`/`DbForm.js` (fetch, JSON, no insert-on-select, `dirty`), explorer/exif rendering, plain map/geocoder modules, reworked layout/tabs/splitter, autocomplete inputs, `default.php` script/link tags.
5. **Cleanup**: delete `class_xmlhttp.js` (once unused), `EncodeHtml`/`DecodeHtml`, `class_fieldfilter.js`, `Selection.js` call; remove Dojo dirs and `package.json` deps/scripts; update `website/scripts/js/GoogleMapKey.js` loading if needed.
6. **Verify**: `php -l` on all changed PHP files; start/connect to the dev SQLite DB and exercise each verb (`POST /images`, `GET`/`PUT`/`DELETE /images/{id}`, `/images/{id}/exif`, `/locations`, `/keywords`, `/species`, `/publish`); open `dbprivate/default.php` in the browser and check: select unsaved image -> no DB write; save -> inserted; edit -> update; delete without/with file; explorer shows done/open/missing correctly; exif pane; map/geocoder; autocomplete.

## Risks

- `updateAll` builds `SET col = :Val$count` from submitted keys and maps `*Date*` -> `strtotime`: must keep the mapping and restrict to known `Images` columns.
- The old insert response was XML and the old `Edit` was a POST; both now JSON + GET/PUT - ensure the client never sends `Fnc` anymore.
- `imgSrc.pathname.replace('/dbprivate/images','')` in the exif call stays (path relative to the image root).
- `publish`/`republish` stay GET and return HTML text (they are links, not data).
- The missing-row click bug goes away with the no-insert-on-select change; keep the `state: "missing"` handling in the explorer so such rows remain selectable and deletable.
