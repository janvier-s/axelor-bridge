# Support Axelor builds without `data-testid` (AOS 8.5.7)

## Why

The bridge was built and verified on AOS 9.1.15, whose front end renders `data-testid` attributes.
AOS 8.5.7 (used at work: local, maquette A, maquette D, PPR) renders none. The content script starts
(`__axelorBridgeStarted` is set, `window.monaco` exists, `.monaco-editor[data-uri]` is present) but
`editorInfo()` finds no `[data-testid^="field:"]` wrapper, so no button is ever added. The script is
public (Greasy Fork, Chrome extension), so it must work on both kinds of build.

Evidence (maquette A, `#/ds/action-meta-actions/edit/2495`, 2026-12-21 10:31 Paris): 0 `data-testid`,
1 editor `inmemory://model/1` with `data-mode-id="xml"`, toolbar buttons
`button._item_…` whose text is the Material icon name (`edit`, `refresh`, `arrow_drop_down`, ...).

## Goals

- On builds without `data-testid`: show "Modifier dans VS Code" on code editors of `#/ds/<action>/edit/<id>`
  forms, and run the full session (open, edit mode, save, refresh, conflict and discard dialogs).
- On builds with `data-testid` (9.1.15): behaviour unchanged, `data-testid` stays the first choice.

## Non-goals

- No list of known forms or fields.
- No parsing of form view definitions.
- No change to the VS Code extension or the protocol.

## Anti-goals

- Never write to the wrong field. When the field is uncertain, refuse with a clear message.

## Approaches

- **A. Match editor text against the record (chosen).** On click, read the record
  (`/ws/rest/<model>/<id>`, already used) and pick the string field whose value equals the editor's
  model text. Version-independent, no maintenance. Fails on empty editor, duplicate values or unsaved
  edits: refuse with a message.
- B. Read the form view definition and find the code-editor field. Exact, but the view format can
  differ between versions and several editors per form complicate it.
- C. Hard-coded table of known forms. Simple, covers only listed forms.

## Design

1. **Field.** `editorInfo()` keeps `data-testid` when present. Otherwise it returns the editor with
   `field` unknown. The session key becomes record + editor model URI when the field is unknown.
   On click, before connecting, the session resolves the field: text from `window.monaco` model for
   the editor URI, record from `fetchRecord`, exactly one string field equal to that text (EOL
   normalized). Zero or several matches: show a diagnostic in the page and stop. No write happens
   before the field is resolved.
2. **Toolbar.** When no `item:*` exists, the toolbar root is the nearest ancestor of the editor
   holding a `button` whose trimmed text is a known icon (`edit`, `save`, `arrow_drop_down`), and
   buttons are found by icon text. Refresh stays the "more" menu entry; its 8.5.7 markup must be
   verified live (read-only: open and close the menu).
3. **Dialogs.** When no `data-testid` dialog exists, fall back to `[role="dialog"]`, read its text,
   and find confirm / cancel buttons by a fallback verified live on 8.5.7.

## Left to the builder

- Exact 8.5.7 markup for the "more" menu refresh item and for dialog buttons (verify live on
  maquette A, read-only where possible; any action that changes data needs the owner's approval).
- Unit tests in `userscript/test` with fakes for both kinds of build.
