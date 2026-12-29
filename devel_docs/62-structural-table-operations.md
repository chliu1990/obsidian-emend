# Stage 62: Structural table Operations

## Scope, ownership, and current verdict

This stage records guarded structural table Operations, their exact compiler and writer behavior, and the real-Obsidian evidence gathered at production HEAD `951df4dc792073bc286195c90d3e4a247ec44050`. The PR09 series base is `ab87743674c0b80b180d4000f617fec91893310a`; Task 3 started at the production HEAD above and changed no production file. Stage 61 and the current ownership documents were not edited by this evidence task.

The selected structural-card surface is supported only with the separately installed fork `chliu1990/obsidian-track-changes`, branch `feature/structural-review-previews`, prerelease `2.4.0-emend.1`, implementation commit `0b1a8804c9b69a1193417ed94bcc0abf68708384`, and release commit `dfefccbb7c373b6886bbd2965a132553f8946f4a`. Overall **`presentationCompatible=false`**. The passing card and byte matrix does not establish upstream compatibility, universal Live Preview or Reading behavior, open-editor CRLF success, or compatibility with any other companion version.

| Evidence field | Observed value |
| --- | --- |
| Selected non-CRLF PR09 fixtures | 9 |
| Actual Full-note/full-range Selection parity cases | 18, all passed |
| Real Accept All/Reject All reset copies | 36, all exact |
| Writer-derived structural cards / complete old/new sides | 14 / 28, all matched |
| `structuralFailures` | `[]` |
| Focused scenarios / assertions | 6 / 613, zero failed |
| Inherited plus default scenarios / assertions | 106 / 2,547, zero failed |
| Combined scenarios / assertions | 112 / 3,160, zero failed |
| Combined request logs / validated PNGs | 171 / 435 |
| Emend root and loaded `main.js` SHA-256 | `4fae44aa8493d6c93bcb02343a503d6e4b2221472e3f9300a51388d4a3f5c00b`; `loadedBundleMatchedRoot: true` in every green summary |
| Overall presentation | `presentationCompatible: false` |

## Exact module ownership and compilation rules

- `src/table-edit-policy.ts` owns structural classification and planning, scanner-owned source geometry, allowlisted token geometry, actual compiled-byte checks, source-bound table identity, and original/annotated/accepted/rejected validation. Safe-cell edits retain minimized replacement behavior; structural row, delimiter, per-row column, and cross-cell replacements use whole-target fixed-`Emend` substitutions.
- `src/critic-markup.ts` owns exact accept/reject projections, including `toAcceptView` beside `toRejectView`. Existing raw pending tokens remain byte-for-byte authoritative.
- `src/operation-edit-strategy.ts` resolves exact original anchors atomically, attaches actual compiled strings before validation, emits structural Operations and public diagnostics, and preserves bounded private correction metadata.
- `src/markdown-edit-guards.ts` delegates table policy to `findTableEditViolation` while retaining fence, inline-code, payload, and request-order guards.
- `src/markdown-scanner.ts` remains the lossless line/container/pipe authority. Coordinators, freshness, writers, and the correction loop retain their existing ownership; Task 3 added no writer or review renderer.
- `tests/fixtures/table-operations.json` owns exact Operations. `tests/fixtures/track-changes-compatibility.json` owns original, bare/Emend annotated, accepted, rejected, and change-count bytes. The ignored runtime harness and mock provider read both tracked catalogs directly rather than maintaining a divergent fixture copy.

Supported geometry is deliberately narrow:

| Class | Required behavior |
| --- | --- |
| Safe cell | Existing insert/remove/replace/comment behavior wholly within one header or body cell; no cell payload CR/LF or unescaped pipe. |
| Complete-row insertion | Exactly one valid body row at a body boundary, after the delimiter, between rows, or at append, with the same container, outer-pipe identity, and exact required ending. |
| Complete-row deletion/replacement | Exactly one complete body row for deletion; header or body replacement with consistent cell count, container, outer pipes, and ending. Header/delimiter deletion remains invalid. |
| Delimiter replacement | One complete valid delimiter with the header's cell count and the same container and ending. |
| Per-row column addition/deletion | One nonoverlapping whole-row replacement for every header, delimiter, and body row; accepted rows have one consistent new cell count. Header/delimiter content keeps its ending outside the token; body targets/replacements include their original ending when present. |
| Cross-cell replacement | Target and replacement stay on one header/body content line, cross at least one real unescaped separator without including an outer pipe, and preserve accepted cell count and outer pipes. |

Complete headers, after-delimiter insertion, blockquote-contained complete rows, no-outer-pipe complete rows, CRLF compiler fixtures, and EOF token boundaries have direct policy/compiler coverage. Whole-table substitutions, incomplete or mixed per-row changes, short/fused rows, malformed delimiters, changed containers, partial rows, invalid endings, and invalid actual compiled bytes fail closed.

For every candidate containing structural Operations, the policy validates the complete affected-table original, actual annotated, accepted, and rejected compositions. It requires consistent cell counts, valid delimiters, stable container/block/outer-pipe identity, exact required row endings, and source-delimiter identity. Source-region and source-delimiter markers are validation-only and are removed before scanning; a missing, ambiguous, disappeared, or substituted source table fails closed. Strictly nested Selection inside a raw pending token remains terminal with `correctionEligible: false`; outside and cross-boundary candidates use actual whole-note token projections and cannot bypass independent checks.

Anchor ambiguity, overlap, insertion conflict, out-of-target ranges, and additional-note-only anchors reject atomically. Candidate-validation failure receives one same-provider correction with bounded private diagnostics; provider, stale, abort, capacity, permission, and write failures receive none. Source-valid `[]` and unchanged replacements remain successful no-ops without freshness reads or writes. Full-note Edit alone uses guarded `vault.modify`; Selection uses only native `editor.replaceRange` at captured UTF-16 offsets after exact freshness. Both require exact disk, captured-editor, every-open-editor, active-target, permission, and abort checks immediately before writing.

## Selected fixture mapping and real request/writer evidence

The nine selected non-CRLF PR09 cases are exactly:

1. `table-cell-escaped-pipe-minimized` — minimized safe-cell control, 2 changes.
2. `table-row-insert-append` — complete-row insertion, 1 change.
3. `table-row-insert-interior` — complete-row insertion, 1 change.
4. `table-row-delete` — complete-row deletion, 1 change.
5. `table-row-replace` — complete-row replacement, 1 change.
6. `table-column-add-per-row` — three matching per-row replacements, 3 changes.
7. `table-column-delete-per-row` — three matching per-row replacements, 3 changes.
8. `table-delimiter-replace` — complete delimiter replacement, 1 change.
9. `table-cross-cell-replace` — same-row cross-cell replacement, 1 change.

Each executed through an actual loopback OpenAI-compatible SSE request in Full-note and full-range Selection modes. Every synthetic response was the exact closed Operations JSON from `table-operations.json`; every request advertised no tools and contained the exact original Full-note or Selection/Smart context. No credentials or authorization headers entered request logs.

Every Full-note parity case made exactly one guarded write with exact `emendAnnotated` editor and disk bytes and zero native replacements. Every Selection parity case made exactly one native replacement at offsets `0..original.length`, with exact bytes and zero guarded writes. Each case then used separate annotated reset copies for actual `track-changes:accept-all-changes` and `track-changes:reject-all-changes`, completed the real confirmation control, and produced exact `accepted` and `rejected` editor/disk bytes. The 36 reset copies caused no additional Emend write.

The focused successful-writer totals are **10 guarded writes and 13 native replacements**: nine Full-note parity writes plus one corrected Full-note write, and nine Selection parity replacements plus three narrower Unicode Selection replacements plus one corrected Selection replacement. Stale and no-op totals are zero writes.

Evidence root: `test_vault/emend-selection-chat-verify/evidence-pr09-table-operations/`. Principal artifacts are `summary.json`, `logs/`, `markdown/`, `resolutions/`, `writer-derived-cards.json`, `structural-diagnostics.json`, `selection-native-undo.json`, `stale-abort-noop-crlf.json`, and `privacy-audit.json`.

## Real cards, Accept All/Reject All, and native undo

The nine writer-derived Full-note documents produced 14 actual structural cards. Every card's old root deep-matched an independently rendered complete all-rejected control, and every new root deep-matched the complete all-accepted control, including element hierarchy, attributes, and text. All 28 sides matched; `structuralFailures: []`. The per-row column cases each displayed three operable cards. Both resolve-all commands existed and remained operable for every reset copy, including both actions in both writer modes for the three-card cases.

Three narrower Selection cases exercised append/interior insertion and cross-cell replacement with a Unicode prefix/suffix. Native replacement offsets and undo results were:

| Fixture | Captured offsets | Observed native behavior |
| --- | --- | --- |
| `table-row-insert-append` | `20..58` | Undo restored the complete original; redo restored exact annotated bytes. |
| `table-row-insert-interior` | `20..74` | Same complete-document restoration, preserving `café`, `值🙂`, decomposed `é`, and `Ω🙂`. |
| `table-cross-cell-replace` | `20..58` | Same complete-document restoration with exact cross-cell markup. |

An outside-Selection target made two invalid-candidate requests, zero writes, and left every byte unchanged. Actual captured documents, replacement calls, and undone/redone strings are preserved in `selection-native-undo.json`.

## Atomic correction, privacy, stale, abort, no-op, and CRLF

Valid-plus-malformed first candidates used a valid first-table row replacement and a malformed second-table header replacement. In both writer modes, the second same-provider request returned only the valid catalog Operations. Correction feedback identified `table-structure-edit`, Operation 2, `replace`, field `replacement`, line 5, without source/replacement/reasoning bytes. Exactly one final write produced the complete corrected document with no first-candidate bytes. Two malformed candidates made two requests and zero writes.

Rejected raw candidates and bounded feedback occurred only in transient same-provider continuations and synthetic request logs. Mock-response log entries contain only `content`; a rejected raw candidate envelope in that content may include rejected summary prose as part of the permitted raw candidate. Separate rejected `reasoning` or `summary` metadata fields are not added to mock-response logs. Private retry instructions, typed correction diagnostics, rejected reasoning/summary metadata, and request/source snapshots are prohibited from ready/schema-3 saves, chat DOM, screenshots, concise results, and every summary/artifact designated as sanitized. The final default-run `persisted-thread-audit.json` contained 15 schema-3 threads and 31 ready messages, all passing the inherited privacy checks.

Fourteen structural stale/abort cases—disk divergence, captured-editor divergence, secondary-editor divergence, wrong target, held-read Stop, immediate Stop, and CRLF disk/LF editor in both modes—each made one request, no correction, and zero writes. CRLF cases returned the exact stale notice and preserved every raw CRLF disk byte. Four `[]`/unchanged structural no-op cases across both modes made no freshness read and no write.

The scanner group also retained malformed cross-cell and list-contained even-backslash candidates as two-request/zero-write rejections with the exact current public structural diagnostic and `field: replacement`. Its CRLF control independently observed raw CRLF disk against the naturally LF-normalized Source editor before submission and failed closed with raw-byte preservation.

## Source, Live Preview, Reading, and presentation limits

The focused presentation scenario observed Source Mode, cursor-outside/inside Live Preview, and supplementary Reading for all 26 selected non-CRLF direct bare/Emend cases. It retained 24 structural cases, 34 cards, and 68 complete old/new comparisons with no structural failures.

- Overall `presentationCompatible=false`.
- `readingAcceptedEquivalent=false` for 22/26 cases; Reading was supplementary and does not compensate for card or Live Preview limitations.
- `table-cell-escaped-pipe-minimized/bare` required the documented list-contained runtime variant; this is not top-level host presentation coverage.
- Both cross-cell forms exposed raw delimiters in Obsidian's own Live Preview host table widget with the cursor outside.
- Four per-row add/delete cases used adjacent/token-touching cursor fallback because no wholly outside-token cursor offset exists.
- Multiline EOF tokens retain the selected ending inside the token payload; no universal formatter normalization is claimed.
- Inherited CRLF companion evidence remains exactly four unique closed-file SourceEdit/PanelHost/`Vault.process` applications. It is not open-editor CRLF card or writer success.

The runtime audit found separate Emend and companion manifests, all five actual review/cursor/resolve-all companion commands, `emendAcceptRejectCommands: []`, and `emendAcceptRejectButtons: []`. Together with the static source/bundle and separate-manifest audit, this supports the absence of an Emend review UI, bundling, and auto-installation.

## Companion provenance and environment

| Surface | Exact identity |
| --- | --- |
| Fork repository / branch | `chliu1990/obsidian-track-changes` / `feature/structural-review-previews` |
| Prerelease | `2.4.0-emend.1` |
| Implementation / release commit | `0b1a8804c9b69a1193417ed94bcc0abf68708384` / `dfefccbb7c373b6886bbd2965a132553f8946f4a` |
| Release `manifest.json` SHA-256 | `8feaf71ee243b58e1f12689ee6ffd159bb1d409a3fd77b197cc3b642a040d8a2` |
| Release `main.js` SHA-256 | `ef94ed22468fcd5527e3502d93b547f2baadb3257c2840e29b1428912182ac5d` |
| Release `styles.css` SHA-256 | `054405ad2607ca8147f17d57a6bba476a9835ca4a5fd7052150b9c16f67b747d` |
| Enabled isolated plugins | `emend`, `track-changes`; BRAT was absent and not required |

Preflight checked the Obsidian and Xvfb executables before launch and verified release manifest ID/version and all three staged/loaded asset hashes directly. It did not require a companion source checkout or a current source-build harness hash. Historical PR08 source-build provenance is separate: implementation `0b1a8804c9b69a1193417ed94bcc0abf68708384`, old manifest version `2.4.0`, old manifest SHA-256 `f89b7d9731b5f1176c44ac39eaacb484fef135d203645f753908acfbd284b6a8`, and the same built `main.js` hash. Historical BRAT 2.2.0 installation evidence is cited only as installation evidence; its compact installed manifest hash was `9aded9df42021a5b247183e1730fe234fd80bfcd55553ef71acda90b8ccca901`. No fresh PR09 BRAT run occurred.

Runtime used Linux `krypton`, kernel `6.12.122+deb13-amd64 #1 SMP PREEMPT_DYNAMIC Debian 6.12.122-1 (2026-12-15)`, `x86_64`; official Obsidian `1.15.0` AppImage; isolated Xvfb `:101` at `1440x1000x24`; CDP `127.0.0.1:19224`; default Obsidian theme with default dark appearance; Node `v20.19.2`; and npm `9.2.0`. Input was trusted CDP-dispatched keyboard/events and DOM interaction. The only provider was `http://127.0.0.1:18766`, an OpenAI-compatible SSE loopback mock with a dummy SecretStorage credential and synthetic notes.

## RED/GREEN, static gates, and runtime commands

Task 1's initial `npx vitest run tests/table-edit-policy.test.ts tests/critic-markup.test.ts` failed for the missing policy module and `toAcceptView`; its focused GREEN was 145/145 before independent review. The review's three mixed-candidate findings were fixed with RED regressions and a final 303/303 covering run; the complete suite then passed 2,284/2,284. Independent Task 1 spec/quality review is clean.

Task 2's integration RED command was:

```bash
npx vitest run tests/track-changes-compatibility.test.ts tests/markdown-edit-guards.test.ts tests/operation-edit-strategy.test.ts tests/request-coordinator.test.ts tests/selection-editor.test.ts
```

It produced 32 expected failures and 524 passing controls. Four subsequent review fix rounds reproduced cross-boundary pending tokens, actual review projections/strict nesting, source-region identity, and source-delimiter identity with RED totals 7/429, 5/443, 6/449, and 3/456 failures/passes respectively. Their covering GREEN totals were 436, 449, 455, and 459; the final broader focused run passed 600/600 and the inherited run 450/450. Task 2 spec/quality and write/security reviews are clean after those four rounds.

The Task 3 local gate passed:

```bash
npm test       # 60 files, 2,343 tests
npm run lint   # exit 0
npm run build  # TypeScript and production esbuild, exit 0
git diff --check
```

Dependencies and the lockfile were unchanged, so `npm ci` was omitted under the contributor gate's existing allowance.

The intentional harness control ran before the focused suite:

```bash
EMEND_VERIFY_EVIDENCE_DIR="evidence-pr09-table-operations-failing-control" timeout --signal=TERM --kill-after=30s 300s node test_vault/emend-selection-chat-verify/verify.mjs --table-operations-failing-control
```

It exited **1**, with 0 passed scenarios, 1 intentional failure, and 0 assertions. Root/loaded bundle SHA-256 `40cd86e9c5e302be7b245ca775858b77dfc438e35e11a28cfd19d9ce61e55d2d` matched within that run. This is separate from product and green-runtime totals.

The final focused gate was:

```bash
EMEND_VERIFY_EVIDENCE_DIR="evidence-pr09-table-operations" timeout --signal=TERM --kill-after=30s 1800s node test_vault/emend-selection-chat-verify/verify.mjs --table-operations
```

It exited 0 with 6/6 scenarios and 613 assertions. Earlier preserved harness-only RED runs identified fixture/setup and transport issues: 4 passed/2 failed/507 assertions for diagnostic attribution and wrong-target capture setup; 5/1/569 for an escaped-newline privacy probe; and 5/1/577 for a transient CDP `Promise was collected` before the outside-Selection request. No production defect was found or patched.

Inherited commands used fresh direct-child evidence directories:

```bash
for group in track-changes-compatibility emend-authorship in-token-rejection stabilization modification-controller markdown-scanner edit-freshness edit-target-flow sessions; do
	EMEND_VERIFY_EVIDENCE_DIR="evidence-pr09-${group}" timeout --signal=TERM --kill-after=30s 1800s node test_vault/emend-selection-chat-verify/verify.mjs "--${group}" || exit 1
done
EMEND_VERIFY_EVIDENCE_DIR="evidence-pr09-default" timeout --signal=TERM --kill-after=30s 1800s node test_vault/emend-selection-chat-verify/verify.mjs
```

| Group | Exit | Scenarios | Assertions |
| --- | ---: | ---: | ---: |
| `--track-changes-compatibility` | 0 | 8 / 0 failed | 857 |
| `--emend-authorship` | 0 | 5 / 0 | 114 |
| `--in-token-rejection` | 0 | 5 / 0 | 62 |
| `--stabilization` | 0 | 6 / 0 | 55 |
| `--modification-controller` | 0 | 6 / 0 | 73 |
| `--markdown-scanner` | 0 | 10 / 0 | 319 |
| `--edit-freshness` | 0 | 24 / 0 | 227 |
| `--edit-target-flow` | 0 | 5 / 0 | 95 |
| `--sessions` | 0 | 9 / 0 | 156 |
| default | 0 | 28 / 0 | 589 |

An intermediate inherited run exposed mock-response logging of rejected reasoning; that harness logging was removed and every affected group rerun from fresh evidence. Scanner expectations were updated to the exact new structural diagnostic/field, and its CRLF setup was aligned with the naturally LF-normalized Source editor. The final combined artifact audit checked all summaries, root/loaded identities, companion provenance, exact parity Operations, resolve-all bytes, actual old/new card roots, native undo documents, privacy, 171 request logs, and 435 PNG signatures.

Independent runtime/privacy review then required two related corrections: the scanner summary retained the private retry prefix/typed diagnostics, and this record incorrectly equated raw candidate summary prose with separate response metadata. The strengthened audit first exited 1 on `evidence-pr09-markdown-scanner/summary.json` with the exact retry-prefix pattern. The summary projection now retains only generic exact-check assertions, public concise diagnostics, request/writer counts, and `sourceUnchanged`; the actual group was rerun with:

```bash
EMEND_VERIFY_EVIDENCE_DIR="evidence-pr09-markdown-scanner" timeout --signal=TERM --kill-after=30s 1800s node test_vault/emend-selection-chat-verify/verify.mjs --markdown-scanner
```

The regenerated group passed 10/319 at evidence HEAD `4e64cab143edda79ce647d58c60e516bab55c786`; production files are identical to `951df4d` and its root/loaded bundle remains `4fae44aa`. The other green summaries remain at `951df4d`. The raw-text audit then passed all 11 green groups, 30 sanitized surfaces, 171 request logs, and 435 PNGs, but subsequent recursive review proved its sanitized/GREEN claim incomplete: escaped JSON string values still held five typed diagnostics. The earlier private-summary evidence remains ignored at `evidence-pr09-markdown-scanner-private-summary-red/`; no evidence JSON was hand-edited.

Fix round 2 first replaced raw-text matching with recursive inspection of parsed JSON string values, including nested serialized JSON strings. Against the fix1 evidence it exited 1 on the scanner summary's typed-code pattern. The inline-code, three container, and review-shadow projections now retain public concise messages, request/writer counts, and `sourceUnchanged` booleans without typed correction diagnostics. The actual scanner group was regenerated again and passed 10/319 at evidence HEAD `0b3f3e3e56b97be52632b07ef48d1076c8a42bee`; production remains identical to `951df4d`, with the same root/loaded bundle. An independent recursive scan and the strengthened complete audit then passed all 11 green groups: 30 sanitized surfaces comprising 21 parsed JSON artifacts and 9 privacy screenshots, 6,134 parsed string values with zero violations, 171 request logs, and 435 PNGs. The intentionally preserved `evidence-pr09-markdown-scanner-private-strings-red/summary.json` independently reports exactly five typed-diagnostic violations, proving the scan distinguishes the old evidence without relying on raw-text escaping or deletion.

## Review status, limitations, and exclusions

Task 1 and Task 2 independent reviews are complete and clean as described above. Task 3 independent runtime/privacy review required the fix 1 metadata/summary corrections above, and fix 1 re-review required the fix 2 recursive parsed-string correction. Both rounds regenerated and re-audited the affected evidence without production changes; the raw-candidate/metadata wording finding remains fixed. Implementer self-review covers both fixes. **Task 3 independent recursive runtime/write/privacy re-review is complete and APPROVED.**

The following limits remain explicit:

1. Linux official Obsidian 1.15.0 under Xvfb/CDP only; Windows, macOS, mobile, other Obsidian versions, and non-default themes were not exercised.
2. Trusted CDP events were not physical OS-level input. Screen readers and assistive technology were not exercised.
3. No real provider, account, credential, external provider call, or paid call was used. Network/privacy observations do not cover unobserved native interfaces.
4. Overall presentation remains incompatible as detailed above; no universal Live Preview, Reading, formatter, cursor, or host-widget claim is made.
5. CRLF companion evidence is closed-file-only; open-editor CRLF divergence fails closed and raw disk bytes are preserved.
6. Companion mock-DOM lifecycle evidence does not establish unexercised physical host disconnect behavior.
7. Only fork prerelease `2.4.0-emend.1` at the declared commits receives this scoped structural-card claim. Upstream and other-version compatibility remain unverified.

Explicit exclusions are whole-table preference, PR10 list/blockquote Operations, PR11 pending-card merging, general fenced-code tracking, image input, Mermaid, new writers or Emend review UI, upstream compatibility, version bumps, tags, release work, merge/publication, and current ownership-document updates. Existing list/blockquote fixtures in the inherited presentation matrix are companion observations only; they do not enable PR10 Operations.


## Final review fix: pending-hidden source-table association

Production commit `eee74e50bfb1a12fcd6045f9d5aac648ae736ead` closes the broad-review pending-header/delimiter bypass and hardens the two abort-during-freshness tests. Its root and loaded bundle SHA-256 is `304e83602d6e5158250f8f42a03a811c36d66bb50e8ba0d5a126cc6a92eb7b95`. No coordinator, writer, freshness, scanner, Operation-type, correction-loop, or PR11 pending-card behavior changed.

### Root cause and implementation

The exact two-step per-row reproducer produced raw scanner tables `[]`, an accepted table with header/body counts `[3,3]`, and a rejected table with `[2,2]`. Inserting a two-cell row outside every pending token succeeded with `changeCount: 1`, producing accepted counts `[3,3,2]` and rejected counts `[2,2]`. Raw-visible tables already entered actual accept/reject composition, but pending header/delimiter cards hid the raw table, so no Operation group or four-view validation existed and replacement compilation could also minimize a structural row.

`src/table-edit-policy.ts` now associates raw-outside Operations with rejected-view source tables when their complete anchor bytes are identical outside existing tokens. It classifies against that projected geometry for canonical whole-target encoding, inverse-maps the source table ranges to raw offsets, and retains actual raw compiled bytes and original Operation diagnostics for the existing composition checks. The source-region/source-delimiter identity checks remain authoritative in both actual whole-note projections. Strictly nested or non-byte-equivalent token-spanning Operations retain the existing CriticMarkup/strict-Selection deferral. Projected-source insertions defer accepted cell-count equality to actual projection validation because pending accepted and rejected column counts can legitimately differ.

### RED/GREEN and complete local gates

The module-level reproduction is preserved in `task-5-final-fix-reproduction.log`. Before production changes, the four-file regression command had **13 failures and 460 passing controls (473 total)**. It covered pending header, delimiter, and per-row header/delimiter cards at policy and real-compiler boundaries, plus exact two-request/one-correction/zero-freshness/zero-write rejection through both Full-note and Selection. Valid controls require canonical whole-target or insertion bytes, exact pending bytes, and exact accepted/rejected documents.

The covering GREEN run passed **473/473**, the broader focused run **614/614**, and the inherited run **450/450**. The complete suite passed **60 files / 2,357 tests**. `npm run lint`, `npm run build`, and `git diff --check` exited 0.

For the Minor test hardening, both freshness tests now require entry through `vi.waitFor` mock-call assertions, attach the rejection expectation immediately, and keep abort and terminal assertions unconditional. A controlled early-abort double produced two expected failures at the required freshness-entry assertions; normal doubles then passed both tests. No production freshness or abort code changed.

### Final-fix real-Obsidian evidence

The ignored synthetic harness added `pending-hidden-table-validation` to the focused group. Across pending header, delimiter, and per-row cards in both writer modes, six invalid candidates each made two requests and one correction with zero freshness reads/writes and unchanged source, while six valid outside-token counterparts made one exact canonical write with preserved pending bytes. Focused successful-writer totals are now **13 guarded writes and 16 native replacements**; stale and no-op totals remain zero.

Commands used fresh direct-child directories under `test_vault/emend-selection-chat-verify/`:

```bash
EMEND_VERIFY_EVIDENCE_DIR="evidence-pr09-final-fix-table-operations" timeout --signal=TERM --kill-after=30s 1800s node test_vault/emend-selection-chat-verify/verify.mjs --table-operations
for group in track-changes-compatibility emend-authorship in-token-rejection stabilization modification-controller markdown-scanner edit-freshness edit-target-flow sessions; do
	EMEND_VERIFY_EVIDENCE_DIR="evidence-pr09-final-fix-${group}" timeout --signal=TERM --kill-after=30s 1800s node test_vault/emend-selection-chat-verify/verify.mjs "--${group}" || exit 1
done
EMEND_VERIFY_EVIDENCE_DIR="evidence-pr09-final-fix-default" timeout --signal=TERM --kill-after=30s 1800s node test_vault/emend-selection-chat-verify/verify.mjs
```

| Group | Exit | Scenarios | Assertions |
| --- | ---: | ---: | ---: |
| `--table-operations` | 0 | 7 / 0 failed | 710 |
| `--track-changes-compatibility` | 0 | 8 / 0 | 857 |
| `--emend-authorship` | 0 | 5 / 0 | 114 |
| `--in-token-rejection` | 0 | 5 / 0 | 62 |
| `--stabilization` | 0 | 6 / 0 | 55 |
| `--modification-controller` | 0 | 6 / 0 | 73 |
| `--markdown-scanner` | 0 | 10 / 0 | 319 |
| `--edit-freshness` | 0 | 24 / 0 | 227 |
| `--edit-target-flow` | 0 | 5 / 0 | 95 |
| `--sessions` | 0 | 9 / 0 | 156 |
| default | 0 | 28 / 0 | 589 |
| **Combined** | **all 0** | **113 / 0** | **3,257** |

Every green summary has production HEAD `eee74e50bfb1a12fcd6045f9d5aac648ae736ead`, matching root/loaded bundle SHA-256 `304e83602d6e5158250f8f42a03a811c36d66bb50e8ba0d5a126cc6a92eb7b95`, `loadedBundleMatchedRoot: true`, and the declared fork `2.4.0-emend.1` asset provenance. The intentional failing control exited **1** with 0 passed scenarios, 1 intentional failure, and 0 assertions; its identity also matched.

The complete recursive artifact/privacy audit passed all 11 green groups: **183 request logs, 436 validated PNGs, 31 sanitized surfaces (22 parsed JSON artifacts and 9 privacy screenshots), and 6,259 recursively parsed string values** with zero private correction/rejected-content violations. It independently checked the six pending rejection and six valid records, exact writer counts, companion assets, enabled-plugin set, request-log credential/header exclusions, and root/loaded identity.

Three focused attempts preserved as `evidence-pr09-final-fix-table-operations-red-{1,2,3}` encountered the known CDP `Promise was collected` transport flake at different older parity/presentation points. The first also contained the corrected harness-only object-versus-array response assertion; the product had already returned the required two-request table rejection. The second completed all 97 new pending assertions, and the third completed parity and all new assertions before the transport error. The unchanged fourth complete run passed 7/710. These attempts are harness transport/setup evidence, not product compatibility failures or silently discarded results.

All environment, presentation, CRLF, companion-version, input, accessibility, and real-provider limitations in the preceding sections remain unchanged. This fix adds no upstream, universal Live Preview/Reading, open-editor CRLF, PR10, PR11, or real-provider claim. Exactly one scoped final re-review remains controller-owned.


## Final boundary fix: zero-length rejected insertion END

Production commit `71548dcb8da425a52e4aa8a76b583fdabc3e834e` addresses the scoped re-review's valid outside-token append regression. Root and loaded bundle SHA-256 is `c056bf7f57ff033ef20c6809a7282c4ae36622501ddfa50fa76336a4c707e943`. The change is limited to `src/table-edit-policy.ts` and its tests; no coordinator, writer, freshness, scanner, correction-loop, or pending-card feature changed.

### Root cause, RED/GREEN, and implementation

The exact pending source contained per-row substitutions followed by insertion `| added | row | three |\n` and suffix `\nAfter`. Raw tables were absent, while accepted and rejected tables were valid. A further valid three-column insertion before `\nAfter` incorrectly returned `table-structure-edit` (`task-5-final-boundary-reproduction.log`). The insertion token has no rejected-view segment, so inverse mapping of the rejected table END selected the preceding segment's `containerEnd`—the insertion token's raw START—and excluded the pending row from composition.

Before production changes, direct policy, real-compiler, Full-note, and Selection regressions produced **4 failures and 477 passing controls (481 total)**. Only the valid appends failed. Invalid-width controls at the same boundary already rejected with two requests, one correction, no freshness reads/writes, and unchanged source.

Projection tokens now retain their projected start and insertion kind. Inverse mapping takes an explicit START/END direction. For an END offset, each zero-length rejected insertion at that boundary maps to its raw token END, with the last such token winning at a shared boundary. START behavior, comment handling, and every nonzero segment remain unchanged. Raw table, row, content, delimiter, and cell ranges pass their natural direction.

The covering run passed **481/481**, broader focused **622/622**, inherited **450/450**, and the complete suite **60 files / 2,365 tests**. `npm run lint`, `npm run build`, and `git diff --check` exited 0.

### Final-boundary runtime and artifact evidence

All 11 green groups used fresh `evidence-pr09-final-boundary-*` directories and production HEAD `71548dcb8da425a52e4aa8a76b583fdabc3e834e`, with matching root/loaded bundle `c056bf7f57ff033ef20c6809a7282c4ae36622501ddfa50fa76336a4c707e943` and `loadedBundleMatchedRoot: true`.

The focused group passed **7 scenarios / 742 assertions**, including **129 pending-card assertions**. Eight invalid pending cases made two requests and one correction with zero freshness reads/writes; eight valid counterparts made one exact canonical write. Two of each exercised the zero-length insertion boundary in Full-note and Selection. Focused successful-writer totals are **14 guarded writes and 17 native replacements**; stale/no-op totals remain zero.

The inherited/default groups retained their previous totals. Combined runtime evidence is **11 groups, 113 scenarios, and 3,289 assertions**, all passing. The intentional failing control exited **1** with 0 passed scenarios, 1 intentional failure, and 0 assertions, with matching head and bundle identity.

The complete recursive artifact/privacy audit passed: **187 request logs, 436 validated PNGs, 31 sanitized surfaces (22 parsed JSON and 9 privacy screenshots), and 6,299 recursively parsed string values** with zero private correction/rejected-content violations. It explicitly checked both insertion-boundary records in each writer mode, all pending records, writer counts, companion assets, enabled plugins, request-log credential/header exclusions, and root/loaded identity.

All limitations and exclusions in the preceding sections remain unchanged. This boundary fix adds no upstream, presentation, CRLF, PR10, PR11, platform, input, accessibility, or real-provider claim. Another independent scoped review remains controller-owned.


## Final block fix: distinguish continuation rows from block content

Production commit `463b4197d63325c80e7ac1b82b3020940ee5c37d` limits the zero-length insertion END override to valid table-row continuations. Root and loaded bundle SHA-256 is `b9ed99867d6e45ac3c3bdca88dd7ffee5eb8c4286276f06d6d7df3a5b92e6cf3`. Only `src/table-edit-policy.ts` and focused tests changed; writer, coordinator, freshness, scanner, correction-loop, and pending-card behavior remain unchanged.

### Root cause and RED/GREEN

The exact source had same-width header/delimiter substitutions, an ordinary body row, and pending insertion `# Heading\n`. Accepted and rejected tables were valid, with the heading only in accepted. Independent whole-row replacement incorrectly returned `table-structure-edit` because the END override included the heading token and required accepted table containment through that token (`task-5-final-block-reproduction.log`).

The final pre-production run had **6 failures and 481 passing controls (487 total)**: heading, blank-line paragraph, and both writer row replacements. Existing three-column row append and invalid-width append controls remained in the suite. A separate old-override mutation run confirmed the blank-line paragraph case failed at both policy and compiler boundaries. A direct delimiter probe without pending header/delimiter cards formed an invalid raw fused table and was not used as valid evidence.

Projection tokens now retain payload content. Table END inverse mapping accepts the source table as optional context and expands through a zero-length insertion only when its payload is one valid continuation row: same container/block/outer-pipe identity, exact required ending, and real table-row syntax. Multi-line/block payloads, headings, and blank-line paragraphs leave END at insertion raw START. Accepted/rejected cell-count consistency remains enforced by actual projection validation. START and every nonzero segment are unchanged, and non-table END ranges do not use the override.

The covering run passed **487/487**, broader focused **628/628**, inherited **450/450**, and complete suite **60 files / 2,371 tests**. `npm run lint`, `npm run build`, and `git diff --check` exited 0.

### Final-block runtime and audit evidence

All 11 green groups used fresh `evidence-pr09-final-block-*` directories with HEAD `463b4197d63325c80e7ac1b82b3020940ee5c37d`, matching root/loaded bundle `b9ed99867d6e45ac3c3bdca88dd7ffee5eb8c4286276f06d6d7df3a5b92e6cf3`, and `loadedBundleMatchedRoot: true`.

The focused group passed **8 scenarios / 767 assertions**. `pending-block-content-validation` contributed **25 assertions**: heading and blank-line paragraph insertions each preserved exact pending bytes and canonical independent row replacement in both writer modes. Eight invalid pending cases retained two requests/one correction/zero freshness/zero writes; twelve valid pending cases made one exact write, including the prior three-column append and four block-content cases. Focused successful-writer totals are **16 guarded and 19 native**, with stale/no-op totals zero.

Inherited/default groups retained their totals. Combined runtime evidence is **11 groups, 114 scenarios, and 3,314 assertions**, all passing. The intentional failing control exited **1** with 0 passed scenarios, 1 intentional failure, and 0 assertions, with matching head and bundle identity.

The complete recursive audit passed: **191 request logs, 437 validated PNGs, 32 sanitized surfaces (23 parsed JSON and 9 privacy screenshots), and 6,336 recursively parsed string values** with zero private correction/rejected-content violations. It explicitly checked both heading and both paragraph records, every prior pending record, writer counts, companion assets, enabled plugins, request-log credential/header exclusions, and root/loaded identity.

All prior limitations and exclusions remain unchanged. This distinction adds no upstream, presentation, CRLF, PR10, PR11, platform, input, accessibility, or real-provider claim. Another independent scoped review remains controller-owned.


## Final adjacent fix: stop at the first non-row insertion

Production commit `ef786c48f36090ac286a9fc8d7a06580563ffacd` makes adjacent zero-length insertion handling ordered. Root and loaded bundle SHA-256 is `593c816c18691e1b810bceb5985f4f1c90d313e9393a6a234bc0deef2634ece1`. Only `src/table-edit-policy.ts` and focused tests changed; writer, coordinator, freshness, scanner, correction-loop, and pending-card behavior remain unchanged.

### Root cause and RED/GREEN

The exact source had same-width header/delimiter substitutions, an ordinary body row, then adjacent pending `# Heading\n` and `| outside | row |\n`. Accepted and rejected original tables were valid; accepted had both block payloads after the table. Independent whole-row replacement rejected because the loop evaluated every insertion at the projected offset independently and retained the later row's raw END, thereby including the earlier heading (`task-5-final-adjacent-reproduction.log`).

Before production edits, policy, compiler, Full-note, and Selection regressions recorded **6 failures and 489 passing controls (495 total)**. Block-then-row and block-then-wider-row failed; row-then-block passed as a characterization control. The wider row also proved that source-table width does not make a post-block row part of the table.

The scan now walks raw-ordered adjacent zero-length insertions, retains each valid continuation-row END, and breaks at the first non-row insertion. No later row can override that boundary. Row-then-block retains the row only; block-then-row retains neither. START, comments, nonzero segments, single row/block cases, the previous zero-length row append, and invalid-width rejection remain unchanged.

The covering run passed **495/495**, broader focused **636/636**, inherited **450/450**, and complete suite **60 files / 2,379 tests**. `npm run lint`, `npm run build`, and `git diff --check` exited 0.

### Final-adjacent runtime and audit evidence

All 11 green groups used fresh `evidence-pr09-final-adjacent-*` directories with HEAD `ef786c48f36090ac286a9fc8d7a06580563ffacd`, matching root/loaded bundle `593c816c18691e1b810bceb5985f4f1c90d313e9393a6a234bc0deef2634ece1`, and `loadedBundleMatchedRoot: true`.

The focused group passed **9 scenarios / 804 assertions**. `pending-adjacent-insertion-validation` contributed **37 assertions** across heading→row, row→heading, and heading→wider-row in both writer modes, with exact pending bytes and canonical whole-row substitution. Eight invalid pending cases retained two requests/one correction/zero freshness/zero writes; eighteen valid pending cases made one exact write. Focused successful-writer totals are **19 guarded and 22 native**, with stale/no-op totals zero.

Inherited/default groups retained their totals. Combined runtime evidence is **11 groups, 115 scenarios, and 3,351 assertions**, all passing. The intentional failing control exited **1** with 0 passed scenarios, 1 intentional failure, and 0 assertions, with matching head and bundle identity.

The complete recursive audit passed: **197 request logs, 438 validated PNGs, 33 sanitized surfaces (24 parsed JSON and 9 privacy screenshots), and 6,389 recursively parsed string values** with zero private correction/rejected-content violations. It explicitly checked all three adjacent sequences in both writer modes, all prior pending records, writer counts, companion assets, enabled plugins, request-log credential/header exclusions, and root/loaded identity.

The first compatibility attempt is preserved as `evidence-pr09-final-adjacent-track-changes-compatibility-red-1`: CDP `Promise was collected` prevented the two bare safe-cell cards and caused 6 passed/2 failed scenarios with 766 assertions. The unchanged retry passed 8/857, and every other inherited/default group passed. An initial focused audit expectation also overcounted each new writer case twice; it was corrected to the actual 19/22 totals before the complete audit passed.

All prior limitations and exclusions remain unchanged. This ordered scan adds no upstream, presentation, CRLF, PR10, PR11, platform, input, accessibility, or real-provider claim. The final independent scoped review found the adjacent-insertion finding addressed with no new Critical or Important breakage and approved PR submission.
