# Axelor ↔ VS Code Bridge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Edit any Axelor Monaco code field in VS Code with live two-way sync, safe Cmd+S/close, conflict detection, per-person history and an opt-in "save to Axelor".

**Architecture:** Monorepo. `extension/` is a fork of `fregante/GhostText-for-VSCode` (imported with history via `git subtree`) that keeps GhostText's WebSocket protocol, uses real files instead of `untitled:` documents, and adds Axelor messages, history (isomorphic-git) and conflict UI. `userscript/` is a Tampermonkey script (published on Greasy Fork) that talks to the extension directly from the Axelor page. `shared/` holds the protocol types and the safety rules used by both.

**Tech Stack:** TypeScript 5, Node 20+, esbuild (bundling both sides, non-minified), vitest (+ jsdom for the userscript), `ws`, `isomorphic-git`, `@vscode/test-cli` + `@vscode/test-electron` (one integration suite), `@vscode/vsce`, `ovsx`.

**Spec:** `docs/superpowers/specs/2026-12-19-axelor-vscode-bridge-design.md`

## Global Constraints

- License MIT; keep upstream `license.txt` and credit "Based on GhostText for VS Code by Federico Brigante".
- Extension must not be named "GhostText". Name `axelor-bridge`, display name "Axelor Bridge (GhostText fork)", settings/commands prefix `axelorBridge`. `publisher` is a placeholder `TODO-publisher` until Task 10.
- Default WebSocket port **4001**; GhostText message format `{title, url, syntax, text, selections}` stays valid in both directions; Axelor additions are optional fields / typed messages.
- Never apply `""` to a non-empty editor/document. A change removing **more than 50%** of the text needs confirmation (browser) or triggers a snapshot first (VS Code).
- `saveToAxelor` defaults to **false**.
- Conflict poll interval default **30 s**, plus on VS Code tab focus.
- Userscript: readable non-minified output, `@grant none`, `@match http://localhost:8080/*` only, `@license MIT`, description says the companion VS Code extension is required. No `@updateURL`/`@downloadURL`.
- No server addresses in code. Must work on macOS, Windows, Linux (paths sanitised; no system git).
- Local test target: AOS at `http://localhost:8080` (admin/admin), record `com.axelor.meta.db.MetaAction/6552`, form `#/ds/action-meta-actions/edit/6552`, field `xml`. Start with `kiri compose up -d` in `~/Work/80-89-reference/81-third-party-repos/81.03-axelor-open-suite`.

## Facts verified on local AOS 9.1.15 (use, don't rediscover)

- `window.monaco` exists; editor element `.monaco-editor[data-uri]`; `monaco.editor.getModel(uri)`; container has `data-mode-id="<lang>"`; the field wrapper ancestor has `data-testid="field:<fieldName>"` (e.g. `field:xml`); a read-only editor's container class contains `_readonly_`.
- Record: `GET /ws/rest/<model>/<id>` → `{status:0, data:[{id, version, updatedBy:{fullName}, updatedOn, <field>}]}`.
- Model of a form action: `POST /ws/action` body `{"action":"<action-from-hash>","model":"com.axelor.meta.db.MetaAction","data":{"context":{}}}` → `data[0].view.model` (the `model` param must be present; any value works).
- Stale save → `{status:-1, data:{causeClass:"jakarta.persistence.OptimisticLockException", title, message}}`.
- Toolbar buttons all have `data-testid="button"`; their label is a Material icon name in `textContent` (`edit`, `add`, `arrow_back`, …). Save/refresh icon names must be confirmed in edit mode (Task 7, Step 1).

## Review Focus

1. Axelor re-renders the form after its own save → new model URI; the session must re-attach to the same VS Code file, not open a second tab. (Task 7 test `reattaches after model swap`.)
2. Same record open in two browser tabs, or two code fields on one record → distinct files per field, shared file per record+field with last-writer sync, no crash. (Task 3 test `paths differ per field`; Task 5 test `second client for same path reuses document`.)
3. VS Code not running, port taken (official GhostText also on 4001), or origin not allowed → a visible diagnostic in the page, not silence. (Task 8 tests.)
4. Record names with `/`, `:`, unicode, 300 chars → valid file names on Windows. (Task 3 test `sanitises hostile names`.)
5. Form in read-only mode when VS Code sends text → the script must not drop the edit silently; it switches the form to edit mode or shows a diagnostic. (Task 7 test `read-only editor shows diagnostic`.)

---

### Task 1: Repo scaffold and upstream import

**Files:**
- Create: `package.json` (npm workspaces `extension`, `userscript`, `shared`), `tsconfig.base.json`, `.gitignore`, `README.md` (stub)
- Import: `extension/` via `git subtree add --prefix extension https://github.com/fregante/GhostText-for-VSCode main`
- Modify: `extension/package.json` (name, displayName, publisher placeholder, settings, commands), build to esbuild

**Interfaces:**
- Produces: `npm run build`, `npm test` at root; `extension/dist/extension.js` entry.

- [ ] **Step 1:** In the project root, run the `git subtree add` above. Expected: `extension/source/extension.ts` exists, `git log` shows upstream history.
- [ ] **Step 2:** Root `package.json` with workspaces, scripts `build`, `test` (vitest run in each workspace), `lint` (tsc --noEmit). Add vitest, typescript 5, esbuild as root devDependencies.
- [ ] **Step 3:** Edit `extension/package.json`: `name: "axelor-bridge"`, `displayName`, `publisher: "TODO-publisher"`, `main: "./dist/extension.js"`, `engines.vscode: "^1.90.0"`, replace `ghostText.*` settings with `axelorBridge.serverPort` (4001), `axelorBridge.allowedOrigins` (string[], default `["http://localhost:8080"]`), `axelorBridge.saveToAxelor` (false), `axelorBridge.pollSeconds` (30); commands `axelorBridge.showHistory`, `axelorBridge.restoreSnapshot`, `axelorBridge.reloadAndApply`, `axelorBridge.disconnect`, `axelorBridge.startServer`, `axelorBridge.stopServer`. Build script: `esbuild source/extension.ts --bundle --platform=node --external:vscode --outfile=dist/extension.js`. Add `isomorphic-git` dependency.
- [ ] **Step 4:** Rename every `ghostText.` config/command/context key in `extension/source/*.ts` to `axelorBridge.`. Run `npm run build`. Expected: build succeeds, `extension/dist/extension.js` created.
- [ ] **Step 5:** Commit `chore: scaffold monorepo and import GhostText for VS Code`.

### Task 2: Shared protocol and safety rules

**Files:**
- Create: `shared/protocol.ts`, `shared/rules.ts`, `shared/rules.test.ts`, `shared/protocol.test.ts`

**Interfaces:**
- Produces:
  - `type Selection = {start: number; end: number}`
  - `type AxelorMeta = {origin: string; model: string; id: number; field: string; version: number; language: string; recordName: string}`
  - `type TextMessage = {title?: string; url?: string; syntax?: string; text: string; selections: Selection[]; axelor?: AxelorMeta}` (GhostText-compatible)
  - Browser→VS Code typed: `{type:"remoteVersion"; version: number; updatedBy: string; updatedOn: string; serverText: string}`, `{type:"saveResult"; ok: boolean; version?: number; serverText?: string; error?: "conflict" | "readonly" | "other"; message?: string}`, `{type:"reloaded"; version: number; text: string}`, `{type:"confirmDeclined"}`
  - VS Code→browser typed: `{type:"save"}`, `{type:"reloadAndApply"; text: string}`, `{type:"config"; saveToAxelor: boolean; pollSeconds: number}`, `{type:"focus"}`
  - `type Message = TextMessage | TypedMessage`; `parseMessage(raw: string): Message | undefined` (invalid JSON or wrong shape → `undefined`)
  - `checkChange(previous: string, next: string): "apply" | "block" | "confirm"`

- [ ] **Step 1: Write failing tests** — `rules.test.ts`:
  - `checkChange("abc","") === "block"`; `checkChange("","") === "apply"`; `checkChange("   \n","") === "apply"` (whitespace-only counts as empty);
  - `checkChange("a".repeat(100),"a".repeat(49)) === "confirm"`; `checkChange("a".repeat(100),"a".repeat(50)) === "apply"`; growth always `"apply"`.
  `protocol.test.ts`: plain GhostText message parses as TextMessage; `{type:"save"}` parses; `"not json"` → `undefined`; `{type:"unknown"}` → `undefined`.
- [ ] **Step 2:** Run `npx vitest run shared` — expect FAIL (modules missing).
- [ ] **Step 3:** Implement both files.
- [ ] **Step 4:** Run `npx vitest run shared` — expect PASS.
- [ ] **Step 5:** Commit `feat(shared): protocol types and change-safety rules`.

### Task 3: File naming and language mapping (extension, VS Code-free)

**Files:**
- Create: `extension/source/naming.ts`, `extension/source/naming.test.ts`

**Interfaces:**
- Consumes: `AxelorMeta` (Task 2)
- Produces: `languageToExtension(monacoLang: string): string` (`xml→xml, groovy→groovy, javascript→js, html→html, sql→sql, jpql→sql, json→json, plaintext/unknown→txt`); `recordRelPath(meta: AxelorMeta): string` → `<host>/<model>/<id>-<recordName>.<field>.<ext>` (host from `origin`, `:` replaced by `_`); `ghostTextRelPath(title: string, now: Date): string` → `ghosttext/<HH-MM-SS>-<title>.txt` for non-Axelor clients.

- [ ] **Step 1: Write failing tests**: `paths differ per field` (same record, fields `xml`/`script` → different paths); `sanitises hostile names` (recordName `a/b:c*?"<>|` + 300 × `é` → no reserved chars, each segment ≤ 120 chars, `filenamify`-style); `maps languages` table above; `host with port` (`https://erp.example.com:8443` → `erp.example.com_8443/...`).
- [ ] **Step 2:** Run `npx vitest run extension/source/naming.test.ts` — FAIL.
- [ ] **Step 3:** Implement with upstream's `filenamify` dependency (`{replacement: '-', maxLength: 120}`).
- [ ] **Step 4:** Run — PASS.
- [ ] **Step 5:** Commit `feat(extension): record file naming and language map`.

### Task 4: History store (extension, VS Code-free)

**Files:**
- Create: `extension/source/history.ts`, `extension/source/history.test.ts`

**Interfaces:**
- Consumes: relative paths from Task 3
- Produces: `class History { constructor(dir: string); snapshot(relPath: string, text: string, meta: {trigger: "open" | "axelor-save" | "remote-save" | "before-destructive" | "restore"; version?: number; origin?: string}): Promise<string | undefined>; list(relPath: string): Promise<Array<{oid: string; date: Date; message: string}>>; read(relPath: string, oid: string): Promise<string> }`
- Uses isomorphic-git with Node `fs`: lazy `git.init`, `git.add`, `git.commit` (author `{name:"axelor-bridge", email:"axelor-bridge@localhost"}`), `git.log({filepath})`, `git.readBlob({oid, filepath})`. Message: `<trigger> <origin> <relPath> v<version>`.

- [ ] **Step 1: Write failing tests** (temp dir per test): snapshot then `list` returns 1 entry with trigger in message; identical text twice → second `snapshot` returns `undefined` and `list` still 1; two files keep separate histories; `read` returns the exact text of an older snapshot (including `<![CDATA[` and CRLF untouched).
- [ ] **Step 2:** Run — FAIL. **Step 3:** Implement. **Step 4:** Run — PASS.
- [ ] **Step 5:** Commit `feat(extension): per-record git history`.

### Task 5: Extension session — real files, safe save/close, origin check

**Files:**
- Modify: `extension/source/extension.ts` (replace `initView`, `openConnection`, `onLocalEdit`, `onDocumentClose`), `extension/source/server.ts` (origin check moved here), `extension/source/state.ts` (Field gains `meta?: AxelorMeta`, `lastBrowserText: string`, `relPath: string`)
- Create: `extension/source/origin.ts` + `origin.test.ts`; `extension/test/integration/session.test.ts`, `extension/.vscode-test.mjs`

**Interfaces:**
- Consumes: Task 2 `parseMessage`, `checkChange`; Task 3 paths; Task 4 `History`
- Produces: `isAllowedOrigin(origin: string | undefined, allowed: string[]): boolean` (true for any `*-extension:` protocol or exact match in `allowed`); files live under `context.globalStorageUri/files/<relPath>`; history under `context.globalStorageUri/history`. `sendToBrowser(relPath: string, msg: Message): void` exported for Tasks 6.

Behaviour to implement: first TextMessage → compute relPath (Axelor meta → `recordRelPath`, else `ghostTextRelPath`), write text to the file, open it (`preview: false`), snapshot `open`. Second client for an already-open relPath reuses the document. Browser text → `WorkspaceEdit` replace (guarded by an in-progress flag), `lastBrowserText = text`; if `checkChange(doc text, text) !== "apply"` snapshot `before-destructive` first. Local edit → send unless in-progress, or `checkChange(lastBrowserText, newText) === "block"`. Save → nothing sent unless `saveToAxelor` (Task 6). Close → close socket, send nothing.

- [ ] **Step 1: Write failing unit test** `origin.test.ts`: `chrome-extension://abc` ok; `moz-extension://x` ok; `http://localhost:8080` ok with default list; `https://evil.com` rejected; `undefined` rejected.
- [ ] **Step 2: Write failing integration tests** (`@vscode/test-cli`, connect a `ws` client with `Origin: http://localhost:8080`): `save keeps connection` (send text, `workbench.action.files.save`, wait 1 s → no message with `text: ""`, socket open, file on disk has the text); `close sends nothing` (close editor → socket closes, no `""` received); `second client for same path reuses document` (two clients with same meta → one open editor); `rejects unknown origin` (Origin `https://evil.com` → socket closed).
- [ ] **Step 3:** Run `npm test -w extension` — FAIL.
- [ ] **Step 4:** Implement.
- [ ] **Step 5:** Run — PASS. Also `npm run build`.
- [ ] **Step 6:** Commit `fix(extension): real files so save/close never wipe or disconnect`.

### Task 6: Extension — conflicts, save-to-Axelor, history commands

**Files:**
- Create: `extension/source/axelor.ts` (handlers for typed messages and commands)
- Modify: `extension/source/extension.ts` (dispatch typed messages, register commands, send `config` on connect and on settings change, send `focus` on `window.onDidChangeActiveTextEditor` to a bridged file)
- Test: `extension/test/integration/axelor.test.ts`

**Interfaces:**
- Consumes: Task 5 `sendToBrowser`, state Field; Task 4 `History`; Task 2 messages
- Produces: commands `axelorBridge.showHistory` (QuickPick of `History.list`, opens `vscode.diff` of snapshot vs current file using an `axelor-bridge-snapshot:` TextDocumentContentProvider), `axelorBridge.restoreSnapshot` (QuickPick → snapshot `restore` → `sendToBrowser({type:"reloadAndApply", text})`), `axelorBridge.reloadAndApply` (current document text → `reloadAndApply`).

Behaviour: `remoteVersion` with version > known → snapshot `remote-save` (serverText), warning `"<updatedBy> saved this record at <local time>"` with buttons **Show diff** (server text vs current file) and **Reload & apply**. Save with `saveToAxelor` on → `checkChange(lastBrowserText, text)`: `block` → error message, nothing sent; `confirm` → modal "This removes more than half of the code. Save to Axelor anyway?"; then `{type:"save"}`. `saveResult ok` → snapshot `axelor-save`, status-bar message. `saveResult conflict` → open diff (serverText vs mine) + **Reload & apply** button. `saveResult readonly/other` → error with message.

- [ ] **Step 1: Write failing integration tests** (fake ws client as browser): `remote version shows warning and snapshots`; `save disabled sends nothing` (default setting); `save enabled sends save` (set `axelorBridge.saveToAxelor` true); `empty save blocked` (document emptied, save → no `save` message); `conflict result opens diff` (assert a diff editor opened); `restore sends reloadAndApply with snapshot text`.
- [ ] **Step 2:** Run — FAIL. **Step 3:** Implement. **Step 4:** Run — PASS.
- [ ] **Step 5:** Commit `feat(extension): conflict warnings, opt-in save to Axelor, history commands`.

### Task 7: Userscript — detection, sync, Axelor actions

**Files:**
- Create: `userscript/src/axelor.ts` (page/record access), `userscript/src/session.ts` (one WebSocket per editor), `userscript/src/ui.ts` (button + toasts), `userscript/src/main.ts`, `userscript/header.txt`, `userscript/build.mjs`; tests `userscript/test/axelor.test.ts`, `userscript/test/session.test.ts` (vitest + jsdom, fake `monaco`, fake WebSocket)

**Interfaces:**
- Consumes: Task 2 protocol and `checkChange`
- Produces (in `axelor.ts`): `findEditors(root: ParentNode): HTMLElement[]`; `editorInfo(el: HTMLElement): {uri: string; field: string; language: string; readonly: boolean} | undefined` (field from closest `[data-testid^="field:"]`, language from `[data-mode-id]`, readonly from class containing `_readonly_`); `parseHash(hash: string): {action: string; id: number} | undefined` (`#/ds/<action>/edit/<id>`); `resolveModel(action: string): Promise<string>` (cached; POST shown in Facts; send `X-CSRF-Token` from the `CSRF-TOKEN` cookie if present); `fetchRecord(model: string, id: number, field: string): Promise<{version: number; updatedBy: string; updatedOn: string; text: string; name: string}>`; `clickToolbar(icon: "save" | "refresh" | "edit"): boolean`.
- `session.ts`: `class Session { constructor(el: HTMLElement, port: number); start(): Promise<void>; stop(): void }`.
- Build: `esbuild userscript/src/main.ts --bundle --format=iife --target=es2020 --banner:js=<header.txt> --outfile=userscript/dist/axelor-vscode-bridge.user.js` (no minify). Header per Global Constraints, `@name Axelor ↔ VS Code bridge`, `@version` from root package.json.

Behaviour: button "Edit in VS Code" overlaid top-right of each editor (MutationObserver for new/re-rendered editors). Start → `GET http://localhost:<port>/` then WebSocket; first message carries `axelor` meta (`recordName` from record `name`, else `id`). Local model changes (non-flush, throttled 50 ms) → send. Incoming text → `checkChange(current, text)`: `block` → ignore + console warn; `confirm` → `window.confirm`, declined → send `{type:"confirmDeclined"}`; else `model.setValue`. Incoming text while readonly → `clickToolbar("edit")`, wait for editor re-render, apply; if impossible → diagnostic. Model URI change for the same field after a re-render → re-attach silently (same socket). Poll `fetchRecord` every `pollSeconds` and on `{type:"focus"}`; on higher version → `remoteVersion`. `{type:"save"}` → `clickToolbar("save")`, then read result (version bump via `fetchRecord` = ok; Axelor error dialog containing "Modification concurrente"/OptimisticLock = conflict with serverText). `{type:"reloadAndApply"}` → `clickToolbar("refresh")`, wait for editor, apply text, reply `reloaded`.

- [ ] **Step 1: Probe (manual, local AOS):** open record 6552, click `edit`, list toolbar icon names (`[...document.querySelectorAll('button[data-testid="button"]')].map(b=>b.textContent.trim())`), and note save/refresh icon names and the concurrent-update dialog's DOM. Write them as constants at the top of `axelor.ts` with a comment "verified on AOS 9.1.15".
- [ ] **Step 2: Write failing tests**: `parseHash` (`#/ds/action-meta-actions/edit/6552` → action+id; list view → undefined); `editorInfo` on a jsdom fixture of the verified DOM chain (field `xml`, language `xml`, readonly true); `blocks empty incoming text`; `confirm declined keeps text and replies`; `reattaches after model swap` (replace `.monaco-editor` with new `data-uri` → still one socket, next local edit is sent); `read-only editor shows diagnostic` (no edit button → toast shown, text not lost); `remote version triggers message`; `first message has axelor meta`.
- [ ] **Step 3:** Run `npm test -w userscript` — FAIL. **Step 4:** Implement. **Step 5:** Run — PASS; `npm run build -w userscript` produces a readable `.user.js` with the header.
- [ ] **Step 6:** Commit `feat(userscript): Axelor editor bridge`.

### Task 8: Userscript diagnostics

**Files:**
- Modify: `userscript/src/session.ts`, `userscript/src/ui.ts`
- Test: `userscript/test/diagnostics.test.ts`

**Interfaces:**
- Produces: `diagnose(error: unknown, stage: "ping" | "socket" | "monaco"): {code: "vscode-not-running" | "not-axelor-bridge" | "origin-rejected" | "local-network-blocked" | "monaco-missing"; message: string}`

Messages (exact copy, English): `vscode-not-running` "VS Code isn't reachable on port <port>. Is VS Code open with the Axelor Bridge extension?"; `not-axelor-bridge` "Something else answers on port <port> (maybe the official GhostText extension). Disable it or change axelorBridge.serverPort."; `origin-rejected` "VS Code refused this page. Add <origin> to axelorBridge.allowedOrigins."; `local-network-blocked` "The browser blocked access to VS Code. Allow local network access for this site."; `monaco-missing` "No code editor API found on this page.".
Detection: ping fails (network error) → vscode-not-running or local-network-blocked (distinguish when `navigator.permissions.query({name:"local-network-access"})` returns `denied`, ignore if unsupported); ping JSON without `"Axelor": true` → not-axelor-bridge (Task 5 must add `Axelor: true` to the ping response — add it there in this task); socket closed before first reply → origin-rejected.

- [ ] **Step 1:** Failing tests, one per code. **Step 2:** Run — FAIL. **Step 3:** Implement (and add `Axelor: true` to `pingResponder` in `extension/source/server.ts`). **Step 4:** Run all tests — PASS.
- [ ] **Step 5:** Commit `feat: connection diagnostics`.

### Task 9: End-to-end check on local AOS

**Files:**
- Create: `docs/e2e-checklist.md` (also used by the coworker on the real server)

- [ ] **Step 1:** Build, install the `.vsix` locally (`npx vsce package -o dist/` in `extension/`, then `code --install-extension`), disable official GhostText for VS Code, install the built userscript in Tampermonkey.
- [ ] **Step 2:** Run the checklist on record 6552 and tick each: connect; edit both ways; Cmd+S in VS Code (stays connected, Axelor intact); close VS Code tab (Axelor intact); quit VS Code (Axelor intact); save in Axelor (session survives re-render); remote change via REST from another session (warning within 30 s, Show diff works); enable `saveToAxelor`, Cmd+S saves record (version bumps); stale save → diff + Reload & apply → save succeeds; Show history / Restore snapshot; stop VS Code → diagnostic shown.
- [ ] **Step 3:** Restore record 6552 to its original text (compare with `GET /ws/rest/...`).
- [ ] **Step 4:** Commit `docs: end-to-end checklist`.

### Task 10: Packaging, docs, publishing (needs the user)

**Files:**
- Modify: `extension/package.json` (real `publisher`, `repository`, `icon`, `license`), `extension/readme.md`, `README.md`, `CHANGELOG.md`
- Create: `docs/install.md` (coworker guide: install extension from Marketplace/Open VSX, disable official GhostText, install userscript from Greasy Fork, add server under the script's Settings → "User matches", set `axelorBridge.allowedOrigins`, allow local network access once; note that `editor.formatOnSave` reformats bridged files and the result syncs to Axelor, with how to turn it off per language)

- [ ] **Step 1:** Ask the user for: Marketplace publisher ID (+ Azure DevOps PAT), Open VSX namespace (+ token), GitHub repo name, Greasy Fork account. Do not proceed without them.
- [ ] **Step 2:** Create the public GitHub repo, push. `npx vsce publish` and `npx ovsx publish` from `extension/`. Expected: both listings live.
- [ ] **Step 3:** User posts `userscript/dist/axelor-vscode-bridge.user.js` on Greasy Fork (paste or GitHub sync if allowed for scripts).
- [ ] **Step 4:** On the user's machine: remove the stop-gap keybinding (`resourceExtname == .ghosttext`) from `~/Library/Application Support/Code/User/keybindings.json` and the "Axelor GhostText guard" Tampermonkey script, after confirming with the user.
- [ ] **Step 5:** Commit `docs: install guide and release metadata`; tag `v0.1.0`.
