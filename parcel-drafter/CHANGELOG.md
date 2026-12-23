# Changelog

Newest first.

## 1.9.1 (2026-12-23)

- Numbered 1.9.1 because a 1.9.0 tag already exists on GitHub from an earlier out-of-order release, so 1.9.0 could not be released again.
- New (off by default): Paste description. Turn on **Paste a legal description** under Entry in the settings and a Paste description button appears above the grid. Paste the text of a deed or plat, press Read description, and the courses are listed for review as Ready, Check or Type by hand. Check means an assumption was made (a direction word with no angle, no unit written, a chord or arc worked out from the other, a curve side taken from the turn), and the list says which. Ticked courses are added to the end of the traverse; courses before the Point of Beginning are added as connection lines. A stated area in the text fills the stated area box when it is empty.
- The reader handles quadrant bearings written with symbols, words or dashes, decimal degrees, chains with links, rods, poles, links and varas, curves given by radius with arc, chord, chord bearing or central angle (including plat style R=, L=, CB=, CH=), and tangent curves with no chord bearing. It does not guess at calls with no bearing ("along the fence"); those are listed for typing by hand.
- Notes for a course are shown on their own full-width row under it, so they read as sentences in a narrow panel.
- Seen in a running app (EB 1.22, Chrome): a six-course description read as 3 ready, 2 to check and 1 to type by hand, and Add put 5 courses in the grid.
- Help guide: a Pasting a legal description section and a troubleshooting line, shown only when the setting is on.
- Tests: the widget has its first test suite, 25 tests for the reader, the help guide and the off-by-default setting. Run from the widget folder with `node --test "tests/*.test.cjs"`.
- Apps already built are unchanged until the setting is turned on.
- Translations: the new text is English until the next `exb-i18n sync`.

## 1.8.8 (2026-12-04)

Checked against Esri's developer guidance for the ArcGIS Maps SDK for JavaScript 5.2.0, the version Experience Builder 1.22 ships.

- Fixed: map popups are put back the way they were found. The widget turns popups off while a map tool is active and used to turn them on again afterwards no matter what, which switched popups on in apps where the author had turned them off. It now remembers the prior state and only restores it.
- Changed: the Edit traverse lookup and the snapping queries can be cancelled. A second click replaces the first lookup, and Clear, changing the map or closing the widget stops requests still running. A cancelled request is not reported as an error.
- Changed: the zoom to the start point is cancelled by a newer zoom and does not animate when the system is set to reduce motion.
- Docs: README names Developer Edition 1.22.
- No change needed: no deprecated Esri widgets, queries start from `createQuery()`, geometry work uses the geometry operators, icon buttons have names, no keys or secrets are saved in the app.

## 1.8.7 (2026-12-03)

- Fixed: Edit traverse could report "No parcel lines with the configured fields were found" when clicking a saved line. The widget sent the click with a search distance and relied on the server to widen it; some enterprise geodatabase feature services ignore that distance, so a click slightly off the line found nothing. It now searches with a small box around the click, which every service handles. The same change applies to snapping the start point to the configured layers.
- Fixed: line and polygon lookups are requested in the map's coordinate system, so the click tolerance means the same thing when the layers are stored in a different one.
- Changed: that one message is now two. "No parcel lines were found where you clicked" when nothing is there, and a message naming the bearing and distance fields when lines are there but hold no values (lines not drawn with this widget).

## 1.8.6 (2026-12-03)

- Fixed: the parcel polygon could fail to save while the lines saved, with a message blaming layer permissions. Values are now fitted to each field's type before saving (an empty or non-numeric value going into a number field is sent as empty, decimals into integer fields are rounded, text longer than the field is cut to fit), since an enterprise geodatabase refuses the whole edit when one value does not fit. Reported on Developer Edition 1.17 against an enterprise geodatabase feature dataset.
- Fixed: layers created with Z values enabled now get Z = 0 on every vertex, so their edits are not refused.
- Changed: each layer is saved and reported on its own. A refused layer gets a sentence with the server's own reason, and a failed save shows the error instead of "Check the console and layer permissions."

## 1.8.5 (2026-12-01)

- Fixed: Save no longer reports that no target layers are configured when they are. The widget relied on another widget or the map to have loaded the layer data sources first; it now creates them itself (from its own data source settings, then by id, then from the service URL) and loads the layer before saving. Reported on Developer Edition 1.17 against an enterprise geodatabase feature service.
- Changed: layers that are configured but cannot be loaded get their own message, and the browser console logs the reason on lines starting with `ParcelDrafter:`.
- Added: a help guide troubleshooting line for target layers that will not load.

## 1.8.4 (2026-09-18)

- Settings: a **Show help guide** option. Turn it off and the question-mark button and the first-run hint both disappear; the guide itself is untouched. Undefined means on, so apps configured before this release keep their help button.

## 1.8.3 (2026-09-18)

- Security: the beacon's session id now falls back to `crypto.getRandomValues` and then to a clock value instead of `Math.random`, which CodeQL flags as insecure randomness (shared beacon 1.1.1). The id only groups one page load's events; it is never a secret or a credential.
- Build: `tsconfig.json` is `jsx: react-jsx` with `jsxImportSource: @emotion/react`, matching the Experience Builder client. ts-loader reads the widget tsconfig, and the previous classic `jsx: react` setting made the settings panel and runtime fail with "Cannot convert undefined or null to object" after a full rebuild. No functional change.

## 1.8.2 (2026-09-18)

- Added: anonymous usage and error telemetry (shared beacon module; off unless the portal publishes an exb-beacon-sink table; telemetry: false in config disables it).

