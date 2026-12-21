# Support Axelor builds without `data-testid` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The userscript (and the Chrome extension built from it) works on AOS 8.5.7, which renders no `data-testid`, while staying unchanged on AOS 9.1.15.

**Architecture:** Every `data-testid` lookup in `userscript/src/axelor.ts` keeps its current selector first and gains a fallback verified on 8.5.7. The field name, absent from the 8.5.7 DOM, is resolved on click by matching the editor text against the record's string fields; the session refuses when the match is not unique.

**Tech Stack:** TypeScript, esbuild, vitest + jsdom (`userscript/test`).

**Spec:** `docs/superpowers/specs/2026-12-21-older-axelor-support-design.md`

## Global Constraints

- `data-testid` selectors stay first; fallbacks run only when they find nothing.
- No write to Axelor before the field is known for sure (anti-goal: never write to the wrong field).
- No change to `extension/` or `shared/` (VS Code side and protocol).
- User-facing messages in French, like the existing ones.
- Each fallback selector carries a `// verified on AOS 8.5.7` comment, like the existing `// verified on AOS 9.1.15`.

## Review Focus

- Empty editor (new action, no code yet): text `''` matches every empty string field → refuse with the "ambiguous" message, not a guess. Test in Task 3.
- Two fields with the same text (e.g. `name` equals the code): refuse. Test in Task 3.
- Editor text with unsaved edits at click time: no match → refuse with a message telling the user to save or refresh first. Test in Task 3.
- Line endings: Monaco may return `\n` while the record holds `\r\n` → compare after EOL normalization (reuse `shared/rules.ts` helper if one exists, else `text.replace(/\r\n?/g, '\n')`). Test in Task 3.
- Several Axelor tabs open, each with its own toolbar: the fallback toolbar root must be the editor's own form, not the first toolbar in the page. Test in Task 1.

---

### Task 0: Capture 8.5.7 markup on maquette A (no code)

Read-only inspection in the Orca browser tab already open on
`https://aos-maquette-a.aos.pok.biz/index.html#/ds/action-meta-actions/edit/2495`, through `orca eval`.
Steps (b) to (d) change UI state but save nothing; ask Janvier before (b).

- [ ] (a) Read mode: outerHTML (attributes only, trimmed) of the editor's `[data-mode-id]` container and of the toolbar buttons. Record whether a read-only class exists (current check: class contains `_readonly_`).
- [ ] (b) Click the `arrow_drop_down` toolbar button, capture the open menu markup (refresh entry: element, text, attributes), press Escape.
- [ ] (c) Click `edit`: capture the toolbar in edit mode (expect a `save` button) and the editor container class.
- [ ] (d) Type one character in the editor (no save), open the menu, click refresh: capture the "changes will be lost" dialog markup (root, body text, buttons). Click its cancel button, then undo the character and leave edit mode without saving. Re-read the record version via `/ws/rest` before and after: it must be unchanged.
- [ ] Save the captured snippets as fixtures in `userscript/test/fixtures-857.ts` (exported HTML strings), with the read date in a comment.

### Task 1: Toolbar fallback

**Files:**
- Modify: `userscript/src/axelor.ts` (`toolbarRoot`, `toolbarButton`, `clickToolbar`, `clickToolbarAsync`, refresh lookup)
- Modify: `userscript/src/session.ts:954,1028` (direct `TOOLBAR_ITEM('save')` / `item:refresh` queries go through helpers)
- Test: `userscript/test/axelor.test.ts`

**Interfaces:**
- Produces: `hasToolbarItem(name: 'save' | 'edit' | 'refresh', root: ParentNode): boolean` (replaces direct `TOOLBAR_ITEM` queries in session.ts). Existing `toolbarRoot`, `clickToolbar`, `clickToolbarAsync` keep their signatures.

- [ ] **Step 1: Failing tests** using `fixtures-857.ts`:
  - `toolbarRoot` returns the editor's own form when two forms (two tabs) are in the document, each with an `edit` icon button.
  - `clickToolbar('edit', root)` clicks the 8.5.7 button whose text is `edit`; returns `false` when absent.
  - `clickToolbarAsync('refresh', root)` opens the `arrow_drop_down` menu and clicks the captured 8.5.7 refresh entry.
  - `hasToolbarItem('save', root)` is true in the captured edit-mode toolbar, false in read mode.
  - Existing 9.1.15 tests still pass unchanged.
- [ ] **Step 2: Run** `npx vitest run userscript/test/axelor.test.ts` (from repo root) → new tests FAIL.
- [ ] **Step 3: Implement.** Fallback root: nearest ancestor of the editor containing a `button` whose trimmed text is one of `edit`, `save`, `arrow_drop_down`. Fallback buttons: by icon text within that root (`TOOLBAR_ICONS`). Refresh: selector from Task 0 (b).
- [ ] **Step 4: Run** `npx vitest run` → all PASS; `npm run lint -w userscript` → no error.
- [ ] **Step 5: Commit** `fix(userscript): find toolbar buttons without data-testid (AOS 8.5.7)`

### Task 2: Dialog fallback

**Files:**
- Modify: `userscript/src/axelor.ts` (`openDialogs`, `dialogText`; new helpers below)
- Modify: `userscript/src/session.ts:976,1075-1083` (use helpers instead of `DIALOG_CANCEL` / `DIALOG_CONFIRM` selectors)
- Test: `userscript/test/axelor.test.ts`

**Interfaces:**
- Produces: `dialogButton(dialog: HTMLElement, kind: 'confirm' | 'cancel'): HTMLElement | undefined`.

- [ ] **Step 1: Failing tests** with the Task 0 (d) fixture: `openDialogs()` finds it; `isDiscardChangesDialog` is true; `dialogButton(d, 'cancel')` and `dialogButton(d, 'confirm')` return the captured buttons. 9.1.15 fixture still works.
- [ ] **Step 2: Run** `npx vitest run userscript/test/axelor.test.ts` → FAIL.
- [ ] **Step 3: Implement.** `openDialogs`: `DIALOG`, else `[role="dialog"]`. `dialogButton`: `data-testid` button first, else the 8.5.7 rule from Task 0 (d). `dialogText`: `[data-testid="body"]`, else the captured body element, else the dialog.
- [ ] **Step 4: Run** `npx vitest run` → all PASS (session tests included).
- [ ] **Step 5: Commit** `fix(userscript): handle Axelor dialogs without data-testid (AOS 8.5.7)`

### Task 3: Resolve the field by matching the record

**Files:**
- Modify: `userscript/src/axelor.ts` (`editorInfo`, `fetchRecord`, new `matchField`)
- Modify: `userscript/src/session.ts:78,111-135,335` (`field` becomes resolved in `start()`; replacement lookup)
- Modify: `userscript/src/bridge.ts:22-26` (`keyFor`)
- Test: `userscript/test/axelor.test.ts`, `userscript/test/session.test.ts`, `userscript/test/bridge.test.ts`

**Interfaces:**
- Produces:
  - `EditorInfo.field` is `''` when the DOM gives no field (8.5.7); `editorInfo` returns info for any `.monaco-editor[data-uri]` inside a `[data-mode-id]` container, wrapper or not.
  - `matchField(record: Record<string, unknown>, text: string): string[]`: names of string fields equal to `text` after EOL normalization; excludes `''` matches (an empty editor never matches).
  - `fetchRecordFields(model: string, id: number): Promise<Record<string, unknown>>`; `fetchRecord` keeps its signature and uses it.
  - `bridge.ts` key: `${action}/${id}/${field || uri}`.

- [ ] **Step 1: Failing tests**
  - `matchField({name: 'x', xml: '<a/>\r\n'}, '<a/>\n')` → `['xml']`.
  - `matchField({name: 'same', xml: 'same'}, 'same')` → `['name', 'xml']`.
  - `matchField({xml: '', name: ''}, '')` → `[]`.
  - `matchField({xml: 'saved'}, 'edited')` → `[]`.
  - `editorInfo` on the 8.5.7 fixture → `{uri: 'inmemory://model/1', field: '', language: 'xml', readonly: <per Task 0 (a)>}`.
  - Session on an 8.5.7 page, record `{xml: <editor text>}`: connects and sends `field: 'xml'` to VS Code.
  - Session with 0 matches: shows `Champ introuvable : le texte de l'éditeur ne correspond à aucun champ de la fiche. Enregistrez ou actualisez la fiche, puis réessayez.` and makes no request after the record read.
  - Session with 2+ matches: shows `Champ ambigu : le texte de l'éditeur correspond à plusieurs champs (<names>). Modification dans VS Code impossible sur cette version d'Axelor.` and stops.
  - Bridge: an 8.5.7 editor gets the "Modifier dans VS Code" button; key uses the URI.
- [ ] **Step 2: Run** `npx vitest run` → new tests FAIL.
- [ ] **Step 3: Implement.** In `start()`, after `attach` and `resolveModel`: if `this.field === ''`, read fields once, `matchField` with `this.model.getValue()`, exactly one → set `this.field`, else throw with the messages above (stage `record`). Replacement after re-render (`reattachIfNeeded`): when the field came from matching, take the only editor inside the same form; if several, stop with the existing "le formulaire a changé" toast.
- [ ] **Step 4: Run** `npx vitest run` and `npm run lint -w userscript` → all PASS.
- [ ] **Step 5: Commit** `feat(userscript): find the code field by its text when the page has no data-testid`

### Task 4: Build and end-to-end check on maquette A

- [ ] `npm run build -w userscript` → `userscript/dist/axelor-vscode-bridge.user.js` built, no error.
- [ ] Install the built script in Tampermonkey (Orca browser), VS Code open with the Axelor Bridge extension.
- [ ] With Janvier's approval: on maquette A, create a test action-script, open it, click "Modifier dans VS Code", edit in VS Code, check the save in Axelor (re-read via `/ws/rest`), then delete the action. Follow `docs/e2e-checklist.md`.
- [ ] Re-run the existing 9.1.15 checks only if a 9.1.15 server is reachable; otherwise report them as not re-verified.
- [ ] Bump version (`package.json`, `userscript/header.txt`), commit `chore: release 0.3.0`. No push and no Greasy Fork publish without Janvier's approval.

## Task 0 findings (2026-12-21, maquette A, MetaAction/2495, read 10:46 to 10:48 Paris, version 0 before and after)

- Editor text equals the record's `xml` and nothing else: `matchField` → `['xml']`.
- Studio form opens in edit mode (`save` shown). No read-only class on the editor container; Monaco `getOption(EditorOption.readOnly)` is reliable (false here): used as the 8.5.7 read-only signal.
- Toolbar buttons live in `._toolbar_…` outside `._formView_…`, both inside the tab's `._tabContent_…`.
- "More" menu: `[data-popper-placement] [role="menu"] button` labelled `Rafraichir`; each opening creates new elements, closing removes them.
- Dialog: `[data-dialog="true"]`, `._modal-body_…`, footer `_btn-secondary_` (Annuler) / `_btn-primary_` (Ok).
- Steps 1 to 3 were implemented in one pass; tests written but not run on this PC (no npm). Syntax checked with Node's TypeScript stripper.

## Open blockers

- **No npm on this PC:** only `node.exe` (v26.15.0) is installed, without npm. Tests and builds need `npm install` (vitest, jsdom, esbuild, typescript). Getting npm is a tool installation: Janvier decides (IT-approved route) or runs Tasks 1 to 4's test/build steps at home.
- **Chrome extension source is not in this repo:** the built `content.js` imports `../52.04-axelor-vscode-bridge/userscript/src`; `background.ts` / `content.ts` live elsewhere. Rebuilding the Chrome extension needs that project.
