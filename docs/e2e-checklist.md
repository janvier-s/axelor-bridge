# End-to-end checklist

Run this on a real Axelor server before relying on the bridge. Use a record whose code you can
afford to change (locally: MetaAction 6552, `#/ds/action-meta-actions/edit/6552`) and **save its
current text first**, so you can put it back at the end.

## Setup

1. Build and package (from the repo root):
   ```sh
   npm install
   npm run build
   cd extension && npx vsce package --no-dependencies -o ../dist/
   ```
   `--no-dependencies` is required: the extension is bundled by esbuild, and without the flag vsce
   walks the npm workspace and fails (`invalid relative path: extension/../...`).
2. VS Code: `code --install-extension dist/axelor-bridge-<version>.vsix`. Disable the official
   GhostText extension, or set `axelorBridge.serverPort` to another port (both default to 4001).
3. Browser: install `userscript/dist/axelor-vscode-bridge.user.js` in Tampermonkey. Add your
   server's address to `@match` and to the VS Code setting `axelorBridge.allowedOrigins`. If you
   changed the port: in the Axelor page console, `localStorage.setItem('axelorBridge.port', '<port>')`.
4. Optional, to make the checks faster: `axelorBridge.pollSeconds` = 5.
5. Back up the record (another terminal, any REST client):
   `POST /callback` with `{"username": ..., "password": ...}`, then
   `GET /ws/rest/com.axelor.meta.db.MetaAction/<id>` with the session cookie and the `X-CSRF-Token`
   header (value of the `CSRF-TOKEN` cookie). Keep the `xml` value.

## Checklist

Open the record's form view in Axelor (read mode is fine).

- [ ] **Connect.** Click "Edit in VS Code" under the code editor. The button reads "Connected to VS
  Code (click to stop)" and VS Code opens `<id>-<name>.xml.xml` with the same text.
- [ ] **Edit both ways.** Type in VS Code: the Axelor editor follows (a read-only form switches to
  edit mode by itself). Type in the Axelor editor: the VS Code file follows.
- [ ] **Cmd+S in VS Code** (with `axelorBridge.saveToAxelor` off): the page stays connected, the
  Axelor text is unchanged and the record is not saved (version unchanged).
- [ ] **Close the VS Code tab.** The page shows "Disconnected from VS Code."; the Axelor text and
  form are untouched.
- [ ] **Quit VS Code** (reconnect first). Same: Axelor untouched, the button returns to "Edit in VS
  Code".
- [ ] **Save in Axelor** (toolbar Save) while connected. The record saves, the button still says
  Connected, typing in VS Code still reaches Axelor, and no second VS Code tab opens. No
  "someone saved" warning follows (it was your own save).
- [ ] **Remote change.** From another session (another browser profile, or REST:
  `POST /ws/rest/<model>/<id>` with `{"data": {"id": <id>, "version": <current>, "xml": "..."}}`),
  change the code. Within the poll interval VS Code warns "<user> saved this record at <time>" with
  **Show diff** and **Reload & apply**. Show diff opens "(Axelor) ↔ VS Code" with the server text on
  the left.
- [ ] **Save to Axelor.** Turn on `axelorBridge.saveToAxelor`, edit in VS Code, Cmd+S. The status
  bar shows "Saved to Axelor (vN)" and the record version went up by one. Cmd+S with nothing
  changed (form in edit mode) also answers "Saved" after ~1.5 s, without a new version.
- [ ] **Stale save.** Make a remote change (previous step), then edit and Cmd+S in VS Code. Axelor's
  "Modification concurrente détectée" dialog is closed by the bridge, VS Code opens the diff and
  offers **Reload & apply**. Click it: Axelor refreshes (it confirms "Les modifications en cours
  seront perdues" by itself), then shows your VS Code text. **Your VS Code file must still hold your
  text** (not the server's). Cmd+S again: "Saved to Axelor", version up by one.
- [ ] **Show history / Restore snapshot.** Command palette → "Axelor Bridge: Show history": a list of
  snapshots (open, axelor-save, remote-save with versions); picking one opens a diff against the
  current text. "Axelor Bridge: Restore snapshot": the picked text appears in the Axelor editor
  (after a refresh); review it and save **in Axelor**. See known issue 2 below about the VS Code file.
- [ ] **VS Code stopped.** Quit VS Code (or run "Axelor Bridge: Stop server") and click "Edit in VS
  Code": the page shows "VS Code isn't reachable on port <port>. Is VS Code open with the Axelor
  Bridge extension?".
- [ ] **Line endings** (only if your records use CRLF): with a CRLF record, connect, edit in VS Code,
  Cmd+S with save-to-Axelor on. Expect "Saved", not a conflict. Check whether the stored text kept
  CRLF (see known issue 1).
- [ ] **Restore** the record's original text and check it byte for byte via REST.

## Results on local AOS 9.1.15 (2026-12-19)

Run by an agent: isolated VS Code 1.151.1 (`extension/.vscode-test`, throw-away profile, port 4101,
poll 5 s) driven through `scripts/e2e/` (WorkspaceEdit, `workbench.action.files.save`,
`closeActiveEditor`, `axelorBridge.*` commands); the built userscript evaluated in Orca's embedded
browser on `http://localhost:8080` (page port override 4101); clicks and typing in Axelor were real
browser input; remote changes were REST updates from a second session. Notification buttons in VS
Code ("Show diff", "Reload & apply") and QuickPick choices were answered by the driver through the
extension's test `ui` hook instead of a mouse click; the code path after the answer is the real one.

| Item | Result | Notes |
| --- | --- | --- |
| Connect | Pass, after fix | First attempt failed: the ping had no CORS header, so the page's `fetch` was blocked and every connect said "VS Code isn't reachable". Fixed in `583ca95`. |
| Edit both ways | Pass | VS Code → Axelor switched the read-only form to edit mode; real typing in Monaco reached VS Code. |
| Cmd+S in VS Code (save-to-Axelor off) | Pass | Connected, Axelor text intact, record version unchanged. |
| Close VS Code tab | Pass | "Disconnected from VS Code." toast; Axelor text and form untouched. |
| Quit VS Code | Pass (approximated quit) | VS Code exited through the test runner (normal shutdown, not Cmd+Q). Axelor untouched; history survived the restart. |
| Save in Axelor | Pass | Version bumped, still connected, no second tab, no warning. AOS 9.1.15 kept the same editor element and model on save, so the re-attach code was not exercised. |
| Remote change via REST | Pass | Warning after ~5 s ("Admin saved this record at …"); Show diff opened "(Axelor) ↔ VS Code". Diff content not inspected by eye. |
| Save to Axelor (version bumps) | Pass | v12, v14, … ; no-op save answered ok after 1.6 s with the version unchanged. |
| Stale save → diff + Reload & apply → save | Pass, after fix | Conflict dialog detected and closed in < 0.3 s; diff opened. First run lost the VS Code edits: Axelor's Refresh is an edit, not a flush, so the server text was sent to VS Code and later saved. Fixed in `dfe52fa`; re-run kept the local text and saved it (v10). |
| Show history / Restore snapshot | Pass, with known issue 2 | History listed 11 snapshots and opened a diff; restoring the oldest snapshot put it in Axelor; saving in Axelor gave the original text back (v15). |
| VS Code stopped → diagnostic | Pass | Both after quitting VS Code and after "Stop server". |
| CRLF / no trailing newline | Pass for save; see known issue 1 | AOS stores the text exactly (no newline added, CRLF kept); the save is reported ok, not as a conflict. |
| Large removal confirm | Pass (extra) | Replacing the text in VS Code asked "removes more than half of the code. Apply it?"; dismissing kept Axelor's text and VS Code warned. |
| Timing: 400 ms settle, 1.5 s no-op save | Holds | Refresh lands ~0.6 s after the click; settle was enough. Except with known issue 1, where the reload waits 2 × 5 s. |
| Refresh path (`item:more` → `item:refresh`) | Pass | From edit mode (dirty, confirm dialog accepted) and from read mode. |
| Record restored | Pass | MetaAction 6552 `xml` equals the original byte for byte (version 15). |

### Known issues (not fixed)

1. **Line endings follow the VS Code document, not the record.** When the bridged file is still
   open in VS Code (or kept in memory after its tab closed) with another EOL than the record,
   VS Code converts the incoming text, and the extension then sends the converted text back: just
   connecting switches the form to edit mode, makes it dirty and changes every line ending; a
   later save stores them. A record saved with CRLF and edited in an LF document is stored as LF.
   Also, a Reload & apply on such a form waits 2 × 5 s (the Monaco model's EOL never matches the
   server text) before applying. Fix idea: in `applyBrowserText` set the document EOL from the
   incoming text (`TextEdit.setEndOfLine`) and record `document.getText()` as the synced text; in
   the userscript compare texts with normalised line endings when waiting for the reload.
2. **Restore snapshot changes Axelor but not the VS Code file.** The file keeps the old text while
   the extension's baseline becomes the snapshot, so the next edit or Cmd+S in VS Code sends the
   old text back over the restored one. Save the restore in Axelor first, then reconnect.
3. **Cmd+S while the form is in read mode** (save-to-Axelor on, nothing changed) shows "save to
   Axelor failed: the form is in read-only mode".
