# End-to-end checklist

Run this on a real Axelor server before relying on the bridge. Use a record whose code you can
afford to change (locally: MetaAction 6552, `#/ds/action-meta-actions/edit/6552`) and **save its
current text first**, so you can put it back at the end.

## Setup

1. Build and package (from the repo root):
   ```sh
   npm install
   npm run build
   npm run package -w extension     # writes dist/axelor-bridge-<version>.vsix
   ```
   The script runs `vsce package --no-dependencies`. The flag is required: the extension is bundled
   by esbuild, and without it vsce walks the npm workspace and fails
   (`invalid relative path: extension/../...`).
2. VS Code: `code --install-extension dist/axelor-bridge-<version>.vsix`. Disable the official
   GhostText extension, or set `axelorBridge.serverPort` to another port (both default to 4001;
   if the port is taken, VS Code shows an error naming the port and the setting). The extension
   listens on `127.0.0.1` only (not on other network interfaces); the page connects to
   `http://127.0.0.1:<port>`.
3. Browser: install `userscript/dist/axelor-vscode-bridge.user.js` in Tampermonkey. Add your
   server's address in Tampermonkey: open the script, **Settings** tab → **User matches** → Add
   (e.g. `https://erp.example.com/*`); do not edit `@match`, an update of the script would reset
   it. Add the same origin to the VS Code setting `axelorBridge.allowedOrigins`.
   **Port:** the page uses 4001 unless the site's `localStorage['axelorBridge.port']` says
   otherwise. If you changed `axelorBridge.serverPort`, set the same port for each Axelor site in
   its page console: `localStorage.setItem('axelorBridge.port', '<port>')`, then reload the page
   (the "Something else answers on port …" diagnostic points here too).
   Chrome may ask once whether the site may access devices on your local network (Local Network
   Access) on the first connect: allow it, otherwise the page shows "The browser blocked access to
   VS Code".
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
- [ ] **Quit VS Code with Cmd+Q** (reconnect first; *verify by hand on the real server*). Same: Axelor untouched, the button returns to "Edit in VS
  Code".
- [ ] **Save in Axelor** (toolbar Save) while connected. The record saves, the button still says
  Connected, typing in VS Code still reaches Axelor, and no second VS Code tab opens. No
  "someone saved" warning follows (it was your own save). *Verify by hand on the real server*: if
  your Axelor redraws the code editor after saving, the session must re-attach to the new editor
  (still Connected, edits still flow) without opening a second VS Code tab.
- [ ] **Remote change.** From another session (another browser profile, or REST:
  `POST /ws/rest/<model>/<id>` with `{"data": {"id": <id>, "version": <current>, "xml": "..."}}`),
  change the code. Within the poll interval VS Code warns "<user> saved this record at <time>" with
  **Show diff** and **Reload & apply** (*click the notification buttons by hand on the real
  server*). Show diff opens "(Axelor) ↔ VS Code" with the server text on
  the left.
- [ ] **Save to Axelor.** Turn on `axelorBridge.saveToAxelor`, edit in VS Code, Cmd+S. The status
  bar shows "Saved to Axelor (vN)" and the record version went up by one. Cmd+S with nothing
  changed (form in edit mode) also answers "Saved" after ~1.5 s, without a new version.
- [ ] **Stale save.** Make a remote change (previous step), then edit and Cmd+S in VS Code. Axelor's
  "Modification concurrente détectée" dialog is closed by the bridge, VS Code opens the diff and
  offers **Reload & apply**. Click it: the status bar says the Axelor form is being reloaded;
  Axelor refreshes (the bridge confirms "Les modifications en cours
  seront perdues" by itself, and no other dialog), then shows your VS Code text. **Your VS Code file must still hold your
  text** (not the server's). Cmd+S again: "Saved to Axelor", version up by one.
- [ ] **Show history / Restore snapshot.** Command palette → "Axelor Bridge: Show history": a list of
  snapshots (open, axelor-save, remote-save with versions); picking one opens a diff against the
  current text. "Axelor Bridge: Restore snapshot": the picked text appears in the VS Code file and,
  after a refresh, in the Axelor editor. Review it and save (Cmd+S with save-to-Axelor on, or in
  Axelor): the restored text is saved, not the text you had before.
- [ ] **Revert in VS Code.** Type in Axelor (the VS Code file becomes unsaved), then in VS Code run
  "File: Revert File". The Axelor text does not change; VS Code warns "file reverted from disk;
  Axelor kept its text" and offers **Reload & apply**.
- [ ] **VS Code stopped.** Quit VS Code (or run "Axelor Bridge: Stop server") and click "Edit in VS
  Code": the page shows "VS Code isn't reachable on port <port>. Is VS Code open with the Axelor
  Bridge extension?".
- [ ] **Line endings** (only if your records use CRLF): with a CRLF record, connect: the form stays
  in read mode and is not dirty. Edit in VS Code, Cmd+S with save-to-Axelor on: "Saved", not a
  conflict, and the stored text still has CRLF everywhere.
- [ ] **Restore** the record's original text and check it byte for byte via REST.

## Results on local AOS 9.1.15 (2026-12-19)

Run by an agent: isolated VS Code 1.151.1 (`extension/.vscode-test`, throw-away profile, port 4101,
poll 5 s) driven through `scripts/e2e/` (WorkspaceEdit, `workbench.action.files.save`,
`closeActiveEditor`, `axelorBridge.*` commands); the built userscript evaluated in Orca's embedded
browser on `http://localhost:8080` (page port override 4101); clicks and typing in Axelor were real
browser input; remote changes were REST updates from a second session. Notification buttons in VS
Code ("Show diff", "Reload & apply") and QuickPick choices were answered by the driver through the
extension's test `ui` hook instead of a mouse click; the code path after the answer is the real one.

Three items are approximated and must be **verified by hand on the real server**: quitting VS Code
with Cmd+Q, clicking the notification and QuickPick buttons, and the re-attach after Axelor redraws
the editor on save (AOS 9.1.15 does not redraw it, so that code never ran).

Fix round 1 (same day, after review): line endings and Restore snapshot fixed (`bf32061`,
`d342078`); connect with a CRLF record, stale save with Reload & apply, Restore snapshot and save
were re-run for real (rows marked "re-run").

| Item | Result | Notes |
| --- | --- | --- |
| Connect | Pass, after fix | First attempt failed: the ping had no CORS header, so the page's `fetch` was blocked and every connect said "VS Code isn't reachable". Fixed in `583ca95`. |
| Edit both ways | Pass | VS Code → Axelor switched the read-only form to edit mode; real typing in Monaco reached VS Code. |
| Cmd+S in VS Code (save-to-Axelor off) | Pass | Connected, Axelor text intact, record version unchanged. |
| Close VS Code tab | Pass | "Disconnected from VS Code." toast; Axelor text and form untouched. |
| Quit VS Code | Pass (approximated; verify Cmd+Q by hand) | VS Code exited through the test runner (normal shutdown, not Cmd+Q). Axelor untouched; history survived the restart. |
| Save in Axelor | Pass (re-attach approximated; verify by hand) | Version bumped, still connected, no second tab, no warning. AOS 9.1.15 kept the same editor element and model on save, so the re-attach code was not exercised. |
| Remote change via REST | Pass (button click approximated; verify by hand) | Warning after ~5 s ("Admin saved this record at …"); Show diff opened "(Axelor) ↔ VS Code". Diff content not inspected by eye. |
| Save to Axelor (version bumps) | Pass | v12, v14, … ; no-op save answered ok after 1.6 s with the version unchanged. |
| Stale save → diff + Reload & apply → save | Pass, after fix (re-run on CRLF) | Conflict dialog detected and closed in < 0.3 s; diff opened. First run lost the VS Code edits: Axelor's Refresh is an edit, not a flush, so the server text was sent to VS Code and later saved. Fixed in `dfe52fa`; re-run kept the local text and saved it (v10). Re-run on a CRLF record after `bf32061`: Reload & apply finished in 1.1 s (was 2 × 5 s), local text kept, saved v20. |
| Show history / Restore snapshot | Pass (re-run after `d342078`; QuickPick choice approximated) | First run: Axelor got the snapshot but the VS Code file kept the old text (fixed). Re-run: restoring the v17 snapshot put it in the VS Code file and in Axelor; Cmd+S sent no old text and saved the snapshot (v21). |
| VS Code stopped → diagnostic | Pass | Both after quitting VS Code and after "Stop server". |
| Connect with a CRLF record | Pass (re-run after `bf32061`) | First run: connecting rewrote every line ending and made the form dirty. Re-run, both with the file already open as LF and with a fresh file: nothing sent back on connect, form stayed in read mode, CRLF kept. |
| CRLF / no trailing newline save | Pass (re-run) | AOS stores the text exactly (no newline added); edit + Cmd+S from an LF document saved with CRLF everywhere (v17, v20, v21), reported ok, not as a conflict. |
| Large removal confirm | Pass (extra) | Replacing the text in VS Code asked "removes more than half of the code. Apply it?"; dismissing kept Axelor's text and VS Code warned. |
| Timing: 400 ms settle, 1.5 s no-op save | Holds | Refresh lands ~0.6 s after the click; settle was enough, also on CRLF records since `bf32061`. |
| Refresh path (`item:more` → `item:refresh`) | Pass | From edit mode (dirty, confirm dialog accepted) and from read mode. |
| Record restored | Pass | MetaAction 6552 `xml` equals the original byte for byte (version 15 after the first run, version 22 after fix round 1). |

### Known issues (not fixed)

1. **Cmd+S while the form is in read mode** (save-to-Axelor on, nothing changed) shows "save to
   Axelor failed: the form is in read-only mode".
2. Mixed line endings in one record are made uniform (CRLF if the text has any CRLF) once the text
   goes through VS Code.
