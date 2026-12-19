# Axelor ↔ VS Code bridge — design

Date: 2026-12-19 · Status: approved 2026-12-19

## Intent

The user's coworkers write Axelor code (actions, scripts, queries) in VS Code with an AI extension,
then copy-paste it into the Monaco code editor of the Axelor web UI. The goal is to remove the
copy-paste: edit any Axelor code field in VS Code, with each person's own keybindings and AI tools,
synced live with the browser.

Coworkers do not use Orca. They run Axelor (AOS 9.x / Axelor Open Platform 8) on a **remote HTTPS
server**, Chrome, Tampermonkey and VS Code (macOS; Windows/Linux possible).

## Background (verified 2026-12-19, local AOS 9.1.15)

- Axelor loads Monaco through its AMD loader, so `window.monaco` exists in the page. Each editor is a
  `.monaco-editor` element with `data-uri` (e.g. `inmemory://model/1`) that resolves with
  `monaco.editor.getModel(uri)`; `getLanguageId()` gives the language (e.g. `xml`). Fields seen so
  far contain XML, Groovy, JavaScript, HTML and JPQL.
- REST: `GET /ws/rest/<model>/<id>` returns the record with its `version`. Example:
  `com.axelor.meta.db.MetaAction/6552`, field `xml`, form URL
  `#/ds/action-meta-actions/edit/6552`.
- Axelor uses optimistic locking: a save carrying a stale `version` with changed content is
  rejected (`status: -1`, `OptimisticLockException`, title "Modification concurrente détectée").
  A save with unchanged content is a no-op and does not bump the version.
- Upstream GhostText (browser extension + `fregante.ghost-text` 1.4.1 for VS Code, MIT,
  `source/{extension,server,state,codelens,vscode}.ts`, protocol in `fregante/GhostText/PROTOCOL.md`)
  works with Axelor but has two bugs we reproduced:
  1. The VS Code tab is an `untitled:` document. Saving it (Cmd+S) or closing / discarding it /
     quitting VS Code makes VS Code empty the document first; `onLocalEdit` forwards `""` to the
     browser (wiping the Axelor editor), then `onDocumentClose` closes the socket ("Disconnected!").
     Upstream issues #309 and #292 (open); our analysis is posted on #309.
  2. VS Code guesses the language of the untitled tab (XML was detected as HTML), and
     `formatOnSave` then reformats it (it broke `<![CDATA[` into `< ![CDATA[`).
- Current stop-gaps on the user's machine (to be removed once this ships): a Tampermonkey guard
  (`~/Work/00-09-system/02-scratch/axelor-ghosttext-guard/`) that vetoes empty `gt:transfer`
  events, and a VS Code keybinding making Cmd+S a no-op in `.ghosttext` tabs.

## Goals

1. Live two-way sync between any Monaco code editor on an Axelor page and a VS Code tab.
2. Cmd+S in VS Code never breaks the connection and never wipes or mangles Axelor content.
3. Closing the VS Code tab or quitting VS Code never changes the Axelor content.
4. Correct language mode and a meaningful file name in VS Code.
5. **Conflict detection**: warn early when someone else saved the record; never overwrite another
   person's saved work.
6. **Per-person history with rollback**: snapshots of each record's code, diff and restore.
7. **Save to Axelor from VS Code** (Cmd+S also saves the Axelor record): fully built, **off by
   default**, enabled by one setting when the team asks for it.
8. Easy distribution to coworkers without marketplaces.

## Non-goals

- No changes to the Axelor server or its modules.
- No shared/team history (per-person history was explicitly chosen).
- No Chrome Web Store publication (the browser side is a userscript).
- No support for non-Axelor sites in the userscript (the VS Code extension stays protocol-compatible
  with official GhostText, which covers other sites).
- No real-time co-editing; only detection of other people's *saved* changes.

## Anti-goals (failure even if it "works")

- Any path where Axelor content is replaced by empty or truncated text without an explicit,
  confirmed user action.
- Any save that silently overwrites another person's saved version.
- A VS Code formatter or the extension altering code that the user did not edit.

## Approaches considered

| Approach | Trade-off | Decision |
|---|---|---|
| Keep official GhostText + guard userscript + keybinding | No build, but Cmd+S stays a no-op, no history, no conflict check, no save-to-Axelor; relies on an extension with no release since 2024 | Stop-gap only |
| Fork both GhostText extensions (VS Code + Chrome) | Full control, but an unpublished Chrome extension needs developer mode and manual updates on every coworker machine | Rejected |
| VS Code extension using Axelor REST directly (no live browser sync) | Most robust, independent of the UI, but no draft step and the extension must handle login to a remote server | Fallback if the UI integration proves fragile |
| **Fork the VS Code extension + Tampermonkey userscript as the browser side** | Userscript is easy to distribute/update; we own both halves; depends on Axelor UI internals (`window.monaco`, form DOM) | **Chosen** |

## Design

### Components

1. **VS Code extension** (fork of `fregante/GhostText-for-VSCode`, MIT; keep the license and credit).
   New name and publisher ID (not "GhostText"). Published on the **VS Code Marketplace and Open VSX**
   (for Cursor/VSCodium). Runs the local WebSocket server (default port 4001, configurable).
2. **Tampermonkey userscript** (`*.user.js`), published on **Greasy Fork**. Runs in the page so it
   can reach `window.monaco` and the Axelor form. Ships with `@match http://localhost:8080/*` only
   (Greasy Fork forbids matching sites the script does not work on); each user adds their Axelor
   server once via Tampermonkey's per-script "User matches" setting, which survives updates.

### Connection and protocol

- Keep GhostText's protocol (JSON messages `{title, url, syntax, text, selections}`) so the fork
  still works with the official GhostText browser extension on other sites. Add optional fields
  for Axelor (e.g. `axelor: {server, model, id, field, version, language, recordName}`) and
  message types for history/conflict/save; unknown fields are ignored by upstream clients.
- The userscript connects directly to `ws://localhost:<port>` (preceded by GhostText's HTTP ping
  if useful). The server must accept the Axelor page origin (upstream only accepts
  `*-extension:` origins): accept origins from a configurable allowlist
  (`axelorBridge.allowedOrigins`), plus `*-extension:` for official GhostText.
- From an HTTPS remote page, Chrome's local-network-access protection asks the user once to allow
  the connection; document this in the install guide.

### Browser side (userscript)

- Detect Monaco editors on Axelor pages (including those added later and re-rendered forms).
- Add an "Edit in VS Code" button on each editor. One click connects that editor; several editors
  can be connected at once, each to its own VS Code tab.
- Identify the record: server origin, model, id, field name, `version`, record name. Model/field
  discovery from the Axelor form is left to the builder (URL hash gives action + id; the REST/view
  metadata or the form state gives model and field).
- Sync: on local edit send text (throttled like upstream, 50 ms); on remote text apply with
  `model.setValue` (or an edit operation preserving undo, builder's call), never echoing it back.
- **Empty-text rule**: never apply an empty text to a non-empty editor (same rule as the current
  guard). Apply a change that removes more than 50% of the text only after a confirmation in the
  browser; the extension snapshots first anyway.
- Re-attach automatically after Axelor re-renders the form (e.g. after saving) and the model URI
  changes, as long as it is the same record and field.
- Conflict polling: every ~30 s, and when VS Code reports the tab gained focus, `GET` the record
  (with the user's session cookie) and compare `version`; report changes to VS Code with the
  updater's name and time (`updatedBy`, `updatedOn`).
- Save-to-Axelor executor (only when the extension says the feature is on): trigger the Axelor
  form save (the form carries the version, so Axelor's optimistic locking applies), then report
  success or the concurrent-update error to VS Code.
- **Retry after a rejected save** (my call): after a concurrent-update error the form still holds
  the stale version, so saving again would fail forever. VS Code shows the diff; once the user has
  merged, a **Reload & apply** action makes the userscript reload the form (fetching the latest
  version), re-apply the merged VS Code text to the editor, and the user saves again (in Axelor,
  or via Cmd+S when save-to-Axelor is on). The same flow applies when the user saves from the Axelor
  form and Axelor rejects it. Nothing is ever force-saved.

### VS Code side (fork)

- **Real files, not `untitled:`**: each connected editor is a real file under the extension's
  storage, at a stable path per record:
  `<storage>/<server-host>/<model>/<id>-<record-name>.<ext>` (field name added when a record has
  several code fields). Cmd+S just writes that file; the connection stays open. Closing the tab
  disconnects without sending anything to the browser. Reopening the same record reuses the path.
- Never forward an edit that results from closing/reverting the document; never forward an empty
  text when the browser's last known text was non-empty.
- Language: map the Monaco language id to the VS Code language and file extension
  (`xml`→`.xml`, `groovy`→`.groovy`, `javascript`→`.js`, `html`→`.html`, `sql`/JPQL→`.sql`,
  unknown→`.txt`).
- Formatting: the extension does not format; the user's `formatOnSave` still applies to the real
  file and its result syncs to Axelor. Builder's call whether to set
  `"[xml]": {"editor.formatOnSave": false}`-style defaults for the storage folder via a
  workspace setting or simply document it.
- **Save to Axelor**: setting `axelorBridge.saveToAxelor` (default `false`). When `true`,
  Cmd+S (file save) also asks the browser to save the Axelor record. Before sending: refuse empty
  text; ask for confirmation if the text is less than half of the last text received from Axelor.
- **Conflict handling**: on a version change reported by the browser, show a warning
  ("<name> saved this record at <time>") with **Show diff** (their current server text vs the
  VS Code text). On a rejected save, open the diff automatically; the user merges by hand and saves
  again. Never overwrite automatically.
- **History**: a git repository per machine in the extension's global storage, one file per
  record (same layout as above). Commit a snapshot:
  - when a record is opened (text as Axelor had it),
  - after each successful Axelor save (ours, or one detected via polling, using the server text),
  - before applying an incoming change that empties the text or removes more than 50% of it.
  Commit messages include server, model, id, Axelor version, trigger and time.
  Commands: **Axelor: Show history** (pick a snapshot, open a diff against current text) and
  **Axelor: Restore snapshot** (push the snapshot text to the Axelor editor; the user reviews and
  saves in Axelor). Use a JavaScript git implementation (e.g. isomorphic-git) so no system git is
  needed (my call, for Windows); no remote.

### Distribution and setup

- Userscript: published on Greasy Fork (decided by the user). Greasy Fork rules: readable,
  non-minified code (a build step is fine if its output is readable), no externally loaded main
  logic, `@license MIT`, description must state that the companion VS Code extension is required.
  Greasy Fork strips `@updateURL`/`@downloadURL`; Tampermonkey updates from Greasy Fork.
- VS Code extension: published on the VS Code Marketplace and Open VSX (decided by the user), so
  coworkers install and update from inside the editor. Needs a Marketplace publisher (Azure DevOps
  token) and an Open VSX namespace/token, set up by the user. Source in a public GitHub repo under the
  user's account. No server addresses in code; each user sets them in settings.
- Platforms (my call): macOS, Windows and Linux. File names sanitised for Windows (reserved
  characters, length).
- Short install guide: install the extension from the Marketplace/Open VSX, uninstall/disable official GhostText for VS Code, install
  userscript, allow local network access once, set `allowedOrigins`.
- On the user's own machine, remove the stop-gap guard script and the Cmd+S keybinding after
  install.

## Decided by the user

- Fork the VS Code extension; replace the Chrome extension with a Tampermonkey userscript.
- Cmd+S must never break the connection; save-to-Axelor built but disabled until coworkers ask.
- Remote HTTPS Axelor server.
- History is per person (per machine) only.
- Userscript published on Greasy Fork; extension on VS Code Marketplace + Open VSX.
- Conflict detection must prevent overwriting someone else's work.

## Left to the builder

- How to discover model/field names from the Axelor form.
- How to trigger the Axelor form save programmatically (button click vs form API).
- Undo-preserving vs `setValue` updates in Monaco.
- Git implementation for history.
- Testing approach (unit tests for protocol/history/rules; manual end-to-end on local AOS
  `http://localhost:8080`, admin/admin, record `MetaAction/6552`).

## Testing on the real server (my call)

The team's remote HTTPS server is not reachable from the build machine. Deliver a short
checklist for a coworker (install, allow local network access, connect, edit, Cmd+S, close tab,
conflict warning, history restore), and make the userscript show clear on-screen diagnostics
(VS Code not running, port blocked, local network access denied, origin not allowed, Monaco not
found) so failures are self-explanatory. If the UI integration proves too fragile there, the
REST-only approach is the fallback.
