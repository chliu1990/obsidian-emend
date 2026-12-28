# Emend 2.11 PR 09 Guarded Structural Table Operations Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable guarded structural table Operations with exact PR08 CriticMarkup encodings, whole-table composition validation, Full-note/Selection parity, atomic correction and write behavior, and real structural-card verification through the declared Track Changes fork prerelease.

**Architecture:** Add a focused `table-edit-policy.ts` that classifies existing Operations, selects minimized versus whole-target replacement compilation, and validates affected tables without expanding the scanner or Operations schema. `operation-edit-strategy.ts` retains response parsing, exact range resolution, compilation, prompts, and diagnostics; `markdown-edit-guards.ts` retains cross-Markdown violation ordering and delegates table policy. Existing coordinators, freshness, CriticMarkup preservation, and the two writers remain unchanged.

**Tech Stack:** Strict TypeScript, Obsidian 1.11.4+ desktop APIs, CodeMirror through Obsidian, OpenAI-compatible `fetch`/SSE, Vitest with Obsidian mocks, ESLint, esbuild/CommonJS for ES2021, and separately installed Track Changes fork prerelease `2.4.0-emend.1`. No new runtime dependency.

**Spec:** [Approved Emend 2.11.0 global release plan, PR 09 row only](/home/chang/.kimi-code/sessions/wd_obsidian-emend_61e31fc4b91e/session_7fbcbcbe-a02f-4964-b3ae-36c56c50d44f/agents/main/plans/captain-marvel-aqualad-jericho.md), [Stage 61 compatibility fixtures and encodings](devel_docs/61-track-changes-compatibility.md), and this focused plan at `docs/superpowers/plans/2026-12-28-emend-2-11-pr09-table-operations.md`.

## Global Constraints

- Base implementation on `ab87743674c0b80b180d4000f617fec91893310a`; the pre-PR09 baseline is 59 files / 2,271 passing tests.
- Keep plugin ID `emend`, view type `emend-chat-view`, existing `emend:` command IDs, and released version metadata stable until the separate 2.11.0 release PR.
- Operations remain the only model-facing edit protocol, using the existing closed `insert`/`remove`/`replace`/`comment` union and bare-array or `{summary, operations}` envelope. Add no structural Operation type or field.
- Resolve exact original anchors atomically; retain existing ambiguity, occurrence, overlap, insertion-conflict, and out-of-target rejection. Never partially apply a rejected candidate.
- Do not substitute a whole table when per-row or smaller Operations are requested. Structural replacements use the PR08 whole-target token encoding; safe single-cell replacements retain deterministic minimization.
- Validate every affected table in original, annotated, accepted, and rejected views before either writer runs. Preserve exact UTF-16 offsets, line endings, Unicode, containers, escaped pipes, and EOF bytes.
- Full-note Edit alone may call guarded `vault.modify`; Selection Edit and Modify Selection may call only native `editor.replaceRange` on the captured range after the existing freshness and permission checks. Add no writer or shared write executor.
- Candidate-validation failure retains exactly one same-provider correction with bounded private diagnostics. Provider, abort, stale, capacity, permission, and write failures get none.
- Preserve strict `in-token-selection` behavior and raw pending-token exclusion. This PR does not merge or revise pending cards.
- Every newly emitted token uses fixed `author="Emend"` through `createEmendCriticMarkupToken`; add no dates, configurable author, comment discussions, or new token kind.
- Track Changes remains separate and is the only review surface. Add no Emend diff/Apply/Reject UI, bundling, automatic installation, or companion runtime detection.
- Declare structural-card support only for `chliu1990/obsidian-track-changes` prerelease `2.4.0-emend.1`, implementation commit `0b1a8804c9b69a1193417ed94bcc0abf68708384`, release commit `dfefccbb7c373b6886bbd2965a132553f8946f4a`. Do not claim upstream compatibility.
- Overall `presentationCompatible=false`; Reading accepted-equivalence remains false for 22/26 PR08 cases, CRLF companion evidence is closed-file-only, and host-widget/cursor/formatter limitations remain.
- Runtime verification uses only ignored `test_vault/`, synthetic notes, loopback OpenAI-compatible SSE/CORS, dummy credentials, and verified fork assets. Do not use real accounts, paid calls, private notes, personal vaults, or real provider credentials.
- Historical stage records, including Stage 61, remain unchanged. Add Stage 62 and update only current ownership documents.
- No PR10 list/blockquote policy, PR11 pending-card merging, image-input work, Mermaid work, version bump, tag, release, merge, workflow change, or Community Directory submission.

## Review Focus

1. **Cross-view malformed tables:** escaped-pipe parity, short rows, malformed delimiters, mixed containers, CRLF, and actual compiled markup can make only one review view invalid. Expected behavior is atomic `table-structure-edit` rejection before freshness or writes. Owning tests: Task 1 `validates original, annotated, accepted, and rejected compositions across multiple tables`, `rejects short rows, malformed delimiters, mixed containers, and partial-row targets`, `preserves escaped pipes, Unicode UTF-16 offsets, CRLF, and EOF token boundaries`, and `rejects invalid actual compiledText even when the declared Operation looks safe`.
2. **Overbroad or incomplete structural edits:** whole-table substitution, partial rows, missing per-row column Operations, and unterminated appended rows must fail instead of producing uneven tables or unrelated cards. Owning tests: Task 1 `rejects whole-table substitution and incomplete per-row column changes`; Task 2 `compiles every selected PR08 table fixture from exact Operations` and `does not prefer whole-table substitution`.
3. **Atomicity and pending markup:** a later malformed Operation, duplicate anchor, overlap, out-of-Selection target, or existing pending token must not produce a partial write, nested card, or incorrect correction classification. Owning tests: Task 2 `rejects a later malformed structural Operation without writing`, `preserves exact anchor, overlap, and Selection confinement diagnostics`, and `preserves strict in-token Selection rejection and unaffected pending bytes`.
4. **Writer and lifecycle regressions:** structural candidates must retain exact freshness, abort, no-op, Full-note/native writer routing, and Selection undo behavior. Owning tests: Task 2 `writes identical structural bytes through Full-note and full-range Selection`, `keeps structural no-ops free of freshness reads and writes`, `keeps stale and aborted structural candidates terminal`; Task 3 `selection-native-undo-and-confinement` and `stale-abort-no-op-crlf`.
5. **Multi-card companion resolution:** per-row column changes and multiple affected rows must retain complete old/new cards and document-wide Accept/Reject controls, while known host/Reading limitations stay explicit. Owning tests: Task 3 `compiler-fixture-parity`, `row-and-multicard-review`, and `source-reading-limits-and-bundle`.

---

## File Responsibility Map

| Path | Responsibility and planned change |
| --- | --- |
| `src/table-edit-policy.ts` | **Create.** Own table-only Operation classification, structural replacement mode, safe-cell policy moved from the guard, affected-table composition views, and table violation selection. Consume scanner projections; do not scan raw lines independently. |
| `src/markdown-edit-guards.ts` | **Modify.** Retain fence/inline/payload guards, public violation types, and first-violation ordering. Delegate all table policy to `table-edit-policy.ts`; accept an optional precomputed table plan. |
| `src/operation-edit-strategy.ts` | **Modify.** Build guarded Operations before compilation, create one table plan, force whole-target substitution only for changed structural replacements, attach actual `compiledText`, and validate before final CriticMarkup preparation. Update both prompts and the table diagnostic. |
| `src/critic-markup.ts` | **Modify narrowly.** Add the accept-view counterpart to `toRejectView` for composition validation. Preserve raw-token matching and fixed-author rendering. |
| `src/markdown-scanner.ts` | Consume existing `MarkdownTable`, `MarkdownTableRow`, strict line, container, and escaped-pipe projections unchanged. |
| `src/replacement-diff.ts` | Continue to own safe-cell and ordinary replacement minimization unchanged. |
| `src/request-coordinator.ts`, `src/selection-editor.ts` | Exercise existing Full-note and Selection coordination unchanged, including composed-note validation and correction. |
| `src/edit-freshness.ts`, `src/note-writer.ts` | Exercise exact freshness and guarded writer behavior unchanged. |
| `tests/table-edit-policy.test.ts` | **Create.** Direct geometry, composition, malformed-input, line-ending, Unicode, and violation-order coverage. |
| `tests/fixtures/table-operations.json` | **Create.** Test-only exact Operations keyed by the selected PR08 table fixture IDs; shared by compiler and ignored runtime harness. |
| `tests/operation-edit-strategy.test.ts`, `tests/markdown-edit-guards.test.ts`, `tests/track-changes-compatibility.test.ts` | Update former fail-closed characterizations and pin exact compiler bytes, malformed diagnostics, fixture parity, no-ops, and pending-token behavior. |
| `tests/request-coordinator.test.ts`, `tests/selection-editor.test.ts` | Pin writer parity, atomic correction, stale/abort behavior, and Selection offsets. |
| `test_vault/emend-selection-chat-verify/table-operations.mjs` | **Create ignored runtime module.** Focused real-Obsidian scenarios consuming the two tracked fixture catalogs. |
| `test_vault/emend-selection-chat-verify/verify.mjs` | **Modify ignored harness only.** Register PR09/failing-control modes, provision the fork identity, and invoke the focused module. |
| `devel_docs/62-structural-table-operations.md` | **Create.** Current technical contract, test evidence, runtime provenance, and honest limitations. |
| `AGENTS.md`, `docs/guides/editing-and-review.md`, `INSTALLATION.md`, `IMPLEMENTATION_PLAN.md`, `ROADMAP.md` | Replace stale PR09 blocking language and declare current behavior, separate installation, and the exact fork prerelease without broadening compatibility claims. |

## Structural Policy Contract

The new policy recognizes only these existing-Operation geometries:

| Operation class | Required geometry and compilation |
| --- | --- |
| Safe cell | Existing insert/remove/replace/comment behavior wholly within one header or body cell. No CR/LF or unescaped pipe in a cell payload. Replacements remain minimized. Existing affected-row original/annotated/accepted/rejected signature checks move into the new module unchanged. |
| Complete-row insert | Insert exactly one valid body row at a body-row boundary, including after the delimiter, between body rows, or append. The anchor and insertion point must identify the same complete boundary. Inserted text must contain exactly one same-container row with the table’s outer-pipe form and exact required line ending. Appending to an unterminated last row is rejected. |
| Complete-row remove | Remove exactly one complete body row, including its original line ending when present. Header and delimiter removal remain invalid. |
| Complete-row replace | Replace exactly one complete header or body row with one valid same-container row, preserving cell count, outer-pipe identity, and exact line ending. Emit one whole-target `Emend` substitution. |
| Delimiter replace | Replace the complete delimiter row, including its original line ending when present, with a valid delimiter having the header’s cell count and the same container/ending. Emit one whole-target substitution. |
| Per-row column add/delete | Supply one nonoverlapping whole-row replacement for every header, delimiter, and body row. Header and delimiter targets/replacements use content-only ranges with the original ending outside the token; body targets/replacements include the original ending when present, matching PR08. Accepted rows must have one consistent new cell count and valid delimiter. Each row emits one whole-target substitution. |
| Cross-cell replace | Target and replacement stay on one header/body content line, the target crosses at least one real unescaped cell separator without including an outer pipe, and accepted cell count/outer pipes remain unchanged. Emit one whole-target substitution. |
| Unchanged replacement | Preserve existing no-op semantics before structural compilation. `[]` and unchanged replacements produce no new markup, freshness read, or write. |

For every candidate containing structural Operations, the policy constructs the complete affected-table original, actual annotated, accepted, and rejected compositions. Original and accepted/rejected projections must scan as one table with consistent header/delimiter/body cell counts, valid delimiter cells, stable container identity, and no short or fused rows. The annotated structural projection retains deleted/original rows as review slots and inserted rows as new review slots; separately, raw annotated bytes must match the allowlisted token geometry and parse as CriticMarkup. Safe-cell-only candidates retain the narrower legacy row checks rather than newly rejecting every pre-existing malformed table.

If composed CriticMarkup is invalid, table validation defers to the existing CriticMarkup/composed-Selection error path so pending-token exclusion and terminal `in-token-selection` classification remain authoritative.

### Task 1: Pure Structural Table Policy and Review-View Composition

**Files:**
- Create: `src/table-edit-policy.ts`
- Create: `tests/table-edit-policy.test.ts`
- Modify: `src/critic-markup.ts:230-253`
- Test: `tests/critic-markup.test.ts`
- Test: `tests/table-edit-policy.test.ts`
- Test: `tests/markdown-scanner.test.ts`

**Interfaces:**
- Consumes: `MarkdownTable`, `MarkdownTableRow`, `MarkdownRange`, `scanMarkdown`, `scanMarkdownEditStructure`, `splitMarkdownTableRow`, `markdownLineNumberAt`, `isMarkdownBlockStart`, `isMarkdownEscaped` from `src/markdown-scanner.ts`; `GuardedMarkdownOperation` and `MarkdownEditViolation` as type-only imports from `src/markdown-edit-guards.ts`; `createEmendCriticMarkupToken`, `parseCriticMarkup`, `prepareCriticMarkupEdit`, and `toRejectView` from `src/critic-markup.ts`.
- Produces:

```ts
export type TableReplacementMode = 'minimized' | 'whole-target';

export interface TableEditPlan {
	readonly fullText: string;
	readonly operations: readonly GuardedMarkdownOperation[];
	readonly tables: readonly MarkdownTable[];
	readonly replacementModes: ReadonlyMap<number, TableReplacementMode>;
}

export function planTableEdits(
	fullText: string,
	operations: readonly GuardedMarkdownOperation[],
): TableEditPlan;

export function getTableReplacementMode(
	plan: TableEditPlan,
	operationNumber: number,
): TableReplacementMode;

export function findTableEditViolation(
	plan: TableEditPlan,
): MarkdownEditViolation | undefined;
```

- Also produces `toAcceptView(text: string): string` in `src/critic-markup.ts`. It unwraps insertion/highlight content and substitution `newText`, removes deletions/comments, preserves all other bytes, and uses the existing parser.

- [ ] **Step 1: Write the failing policy and accept-view tests**

In `tests/table-edit-policy.test.ts`, add these focused cases with local helpers that construct absolute `GuardedMarkdownOperation` ranges:

1. `classifies safe-cell replacements as minimized and structural replacements as whole-target`:
   - Safe `one \\| two` → `first \\| second` is `minimized`.
   - Complete row, delimiter, per-row column, and `one | two` → `first | second` replacements are `whole-target`.
   - Unchanged row replacement is `minimized`.
2. `accepts the PR08 row, per-row column, delimiter, and cross-cell geometries`:
   - Assert `findTableEditViolation(planTableEdits(...))` is `undefined` for append/interior insertion, deletion, replacement, three-row column add/delete, delimiter replacement, and cross-cell replacement using exact Stage 61 strings.
   - Also accept complete header replacement, insertion immediately after the delimiter, a blockquote-contained complete-row replacement, and a no-outer-pipe complete-row replacement. Pin the same cell counts, containers, and exact line endings required by the Structural Policy Contract.
3. `rejects whole-table substitution and incomplete per-row column changes`:
   - Both rejected-alternative whole-table fixtures return `table-structure-edit`.
   - Changing only the header from two to three cells, omitting one body row, or mixing two- and three-column accepted rows rejects with the earliest responsible one-based Operation number.
4. `rejects short rows, malformed delimiters, mixed containers, and partial-row targets`:
   - Exercise a two-cell header with a one-cell body, `| --- | nope |`, a quote/list container change, a row target missing its leading/trailing outer pipe, and an insertion whose text lacks its required final LF/CRLF.
5. `validates original, annotated, accepted, and rejected compositions across multiple tables`:
   - One candidate edits two tables; a malformed second table rejects the entire plan.
   - Include a valid row insertion plus an independent safe-cell edit in another table.
6. `preserves escaped pipes, Unicode UTF-16 offsets, CRLF, and EOF token boundaries`:
   - Use `| Café \\| 茶 | Cafe\u0301 |`, `值🙂`, and decomposed `e\u0301`; assert exact `start`/`end`.
   - Compile CRLF row replacement expectations ending in `~~}` with no extra raw LF after the closing delimiter, while accepted/rejected documents end in exactly one CRLF.
   - Cover odd/even backslash parity before a pipe.
7. `rejects invalid actual compiledText even when the declared Operation looks safe`:
   - Supply a structural Operation with altered `compiledText` that exposes an extra unescaped pipe or drops a row ending; assert rejection uses actual compiled bytes rather than a synthetic fallback.
8. `returns the first table violation in request order`:
   - Give Operations 1 and 3 different table violations and assert Operation 1 is returned with its original line and field.
9. `defers invalid pending-token compositions to CriticMarkup validation`:
   - A candidate nested inside an existing raw table token returns no premature table violation, allowing the existing composed-markup path to classify it.
10. In `tests/critic-markup.test.ts`, add `projects exact accepted views without changing reject views`:
    - Assert `toAcceptView` on Stage 61 row/column/cross-cell strings equals each fixture’s `accepted`.
    - Assert comments disappear, highlights unwrap, original `toRejectView` results remain unchanged, and malformed markup throws through the existing parser.

- [ ] **Step 2: Run the tests to verify the expected failure**

Run:

```bash
npx vitest run tests/table-edit-policy.test.ts tests/critic-markup.test.ts
```

Expected: FAIL because `src/table-edit-policy.ts` and `toAcceptView` do not exist. Existing CriticMarkup tests must remain passing.

- [ ] **Step 3: Implement the pure table policy and accept projection**

Create `src/table-edit-policy.ts` with the interfaces and Structural Policy Contract above. Move the existing safe-cell row-signature logic from `markdown-edit-guards.ts` conceptually without changing its accepted inputs or fallback renderer calls; Task 2 removes the old copy. Use one original scanner pass per plan, actual `compiledText` for annotated composition, and descending original-offset/request-order composition.

Add `toAcceptView` beside `toRejectView` in `src/critic-markup.ts`, reusing `parseCriticMarkup` and exact source slicing.

- [ ] **Step 4: Run focused tests to verify they pass**

Run:

```bash
npx vitest run tests/table-edit-policy.test.ts tests/critic-markup.test.ts
```

Expected: PASS, including all four view families and exact accept/reject reconstruction.

- [ ] **Step 5: Run inherited scanner/guard regressions and static checks**

Run:

```bash
npx vitest run tests/table-edit-policy.test.ts tests/critic-markup.test.ts tests/markdown-scanner.test.ts tests/markdown-edit-guards.test.ts
npx tsc -noEmit -skipLibCheck
npx eslint src/table-edit-policy.ts src/critic-markup.ts tests/table-edit-policy.test.ts tests/critic-markup.test.ts
git diff --check
```

Expected: all commands exit 0. Existing production guard behavior remains enabled and unchanged at this task boundary.

- [ ] **Step 6: Commit the pure policy**

```bash
git add src/table-edit-policy.ts src/critic-markup.ts tests/table-edit-policy.test.ts tests/critic-markup.test.ts
git commit -m "feat: add structural table edit policy"
```

- [ ] **Step 7: Obtain independent task review**

A fresh reviewer must issue both spec-compliance and quality verdicts on the Task 1 brief, report, and complete diff. Review specifically the four-view composition, token geometry, line-ending/Unicode offsets, no partial writer enablement, and scanner ownership. Resume the same implementer for any Critical/Important finding, add a failing regression before each fix, rerun Steps 4–5, and commit the review fix before Task 2.

### Task 2: Compiler Integration, Exact PR08 Encodings, and Atomic Writer Parity

**Files:**
- Modify: `src/markdown-edit-guards.ts:1-165,296-406`
- Modify: `src/operation-edit-strategy.ts:59-205,300-360`
- Create: `tests/fixtures/table-operations.json`
- Modify: `tests/markdown-edit-guards.test.ts`
- Modify: `tests/operation-edit-strategy.test.ts`
- Modify: `tests/track-changes-compatibility.test.ts`
- Modify: `tests/request-coordinator.test.ts`
- Modify: `tests/selection-editor.test.ts`
- Test: `tests/critic-markup.test.ts`
- Test: `tests/replacement-diff.test.ts`
- Test: `tests/edit-response.test.ts`
- Test: `tests/edit-freshness.test.ts`
- Test: `tests/note-writer.test.ts`
- Test: `tests/request-isolation.test.ts`
- Test: `tests/modification-controller.test.ts`

**Interfaces:**
- Consumes: Task 1 `planTableEdits`, `getTableReplacementMode`, `findTableEditViolation`, `TableEditPlan`, and `toAcceptView`; existing `createReplacementCompiler`, `createEmendCriticMarkupToken`, `prepareCriticMarkupEdit`, and both coordinators.
- Produces:

```ts
export function findMarkdownEditViolation(
	fullText: string,
	operations: readonly GuardedMarkdownOperation[],
	tablePlan?: TableEditPlan,
): MarkdownEditViolation | undefined;
```

- `operation-edit-strategy.ts` constructs one `TableEditPlan` before compiling changes. For each changed structural `replace`, `getTableReplacementMode(...) === 'whole-target'` selects `createEmendCriticMarkupToken('substitution', `${operation.target}~>${operation.replacement}`)`; all other replacements use the existing single `createReplacementCompiler()` instance. It then assigns each actual compiled string to the corresponding `GuardedMarkdownOperation.compiledText` and passes the same plan to `findMarkdownEditViolation`.
- Produces test-only `operationsByFixtureId` data in `tests/fixtures/table-operations.json`; it contains exact Operations for the ten selected table fixtures and no list/blockquote or rejected-alternative Operations.

- [ ] **Step 1: Write failing exact-encoding and guard-integration tests**

Create `tests/fixtures/table-operations.json` with this exact shape:

```json
{
	"operationsByFixtureId": {
		"table-row-replace": [
			{
				"type": "replace",
				"target": "| one | two |\n",
				"replacement": "| first | second |\n"
			}
		]
	}
}
```

Complete the ten entries as follows:

- `table-cell-escaped-pipe-minimized`: one replacement of `one \\| two` with `first \\| second`.
- `table-row-insert-append` and `table-row-insert-interior`: insert `| middle | added |\n` after the complete preceding body row including its LF.
- `table-row-delete`: remove `| one | two |\n`.
- `table-row-replace`: the exact example above.
- `table-column-add-per-row` and `table-column-delete-per-row`: three replacements each; header/delimiter exclude LF, body includes LF, exactly matching Stage 61.
- `table-delimiter-replace`: replace `| --- | --- |\n` with `| :--- | ---: |\n`.
- `table-cross-cell-replace`: replace `one | two` with `first | second`.
- `table-crlf-row-replace`: replace `| one | two |\r\n` with `| first | second |\r\n`.

In `tests/track-changes-compatibility.test.ts`, add `compiles every selected PR08 table fixture from exact Operations`:

```ts
for (const fixture of selectedTableFixtures) {
	const response = JSON.stringify(operationsByFixtureId[fixture.id]);
	expect(compileEditOperations(fixture.original, response)).toBe(fixture.emendAnnotated);
	expect(operationEditStrategy.prepareEdit(fixture.original, response).changeCount)
		.toBe(fixture.changeCount);
}
```

Also assert the key set is exactly the ten PR09 table IDs, excludes `table-column-add-whole-table`, `table-column-delete-whole-table`, list, and blockquote IDs, and that `toRejectView(compiled) === fixture.original` plus `toAcceptView(compiled) === fixture.accepted`.

Add exact compiler-byte tests for every enabled geometry not represented by those ten fixtures:
- Replace `| A | B |\n` with `| Alpha | Beta |\n` in the three-row source and require one whole-header substitution with its LF inside the token, exact original/accepted/rejected projections, and no other changed bytes.
- Insert `| first | body |\n` at the boundary immediately after `| --- | --- |\n` and require one insertion token before the original body row.
- Replace a complete row in `> | A | B |\n> | --- | --- |\n> | one | two |\n` with `> | first | second |\n`, preserving every `> ` prefix inside the whole-row token.
- Replace `A | B\n--- | ---\none | two\n` body `one | two\n` with `first | second\n`, preserving the no-outer-pipe form.
- For each case, assert exact `compileEditOperations` output, `toRejectView(compiled) === original`, `toAcceptView(compiled) === accepted`, and the expected change count. A malformed container, outer-pipe-form change, or missing required ending must throw `table-structure-edit` before any writer.

Update former fail-closed tests:

- Delimiter tests now permit the complete valid replacement but still reject partial delimiter text, insertion, removal, and comments.
- Complete rows and cross-cell replacements are accepted only in their canonical geometry.
- `keeps row, column, delimiter, and cross-cell Operations fail-closed` becomes `rejects noncanonical whole-table, partial-row, and incomplete-column Operations`.
- Add `does not prefer whole-table substitution`: the exact per-row column Operations produce three cards and `changeCount: 3`, while the whole-table alternative throws `table-structure-edit`.

- [ ] **Step 2: Write failing prompt, diagnostic, and no-op tests**

In `tests/operation-edit-strategy.test.ts`:

1. Replace the old “only text edits within one cell” prompt expectation with assertions for complete rows, matching per-row columns, delimiter replacement, same-row cross-cell replacement, minimized safe cells, and `Do not replace a whole table`.
2. Change the exact public table diagnostic expectation to:

```text
Operation 1 changes table structure at line 1; use complete row Operations, matching per-row column Operations, a complete delimiter-row replacement, a same-row cross-cell replacement, or text within one existing cell, and keep every original, annotated, accepted, and rejected table view valid. No edits were applied.
```

3. Add `keeps structural no-ops free of freshness reads and writes` at coordinator level for `[]` and an identical complete-row replacement: `applied: false`, `changeCount: 0`, one request, no freshness read, and zero writes.

In `src/operation-edit-strategy.ts`, use this exact replacement for `MARKDOWN_STRUCTURE_PROMPT` during implementation:

```text
Do not target or insert inside fenced code. Inline code targets must include the complete backtick-delimited span. Tables allow text edits within one existing cell, complete body-row insert/remove and complete header/body-row replace, one complete delimiter-row replacement, same-row cross-cell replacement, and column changes only as separate whole-row replacements for every header, delimiter, and body row. Do not replace a whole table. Preserve exact line endings, containers, escaped pipes, and valid original, annotated, accepted, and rejected table structure. Use whole-row substitutions for structural replacements and minimized replacements for safe cell text.
```

- [ ] **Step 3: Write failing Full-note/Selection, correction, and pending-token tests**

Add these cases:

1. `writes identical structural bytes through Full-note and full-range Selection`:
   - Use `table-column-add-per-row`; Full-note calls `writer.write(file, fixture.emendAnnotated)` once and zero native replacements.
   - Full-range Selection calls `replaceRange(fixture.emendAnnotated, 0, fixture.original.length)` once and zero guarded writes.
   - Result has `applied: true` and `changeCount: 3`.
2. `preserves Selection offsets and outside Unicode for structural rows`:
   - Use a list-contained table with prefix/suffix `Café`, `值🙂`, and `e\u0301`; a narrower complete-row Selection produces the expected native call at exact UTF-16 offsets and unchanged outside bytes.
   - Add coordinator-level atomic write cases for complete header replacement, after-delimiter insertion, blockquote-contained row replacement, and no-outer-pipe row replacement. Exercise each through Full-note or full-range Selection and assert exactly one expected writer call with the exact compiler bytes. Add one malformed counterpart for each geometry and assert two invalid-candidate requests, zero freshness reads, zero writes, and unchanged source.
3. `rejects a later malformed structural Operation without writing`:
   - First response contains one valid row replacement and a second incomplete-column Operation; second response repeats the malformed Operation.
   - Assert exactly two same-provider requests, `onRetry` once, bounded diagnostics identifying Operation 2, zero freshness reads, zero writes, and no source/replacement sentinel in public or correction feedback.
4. `applies one corrected structural candidate atomically`:
   - First response has the later malformed Operation; correction contains valid per-row Operations.
   - Assert exactly two requests and exactly one write of the complete corrected annotation, with no bytes from the first candidate.
5. `preserves exact anchor, overlap, and Selection confinement diagnostics`:
   - Repeated complete rows without `occurrence` retain `ambiguous-target`; out-of-range occurrence retains `occurrence-out-of-range`; row/cell overlaps retain `overlapping-targets`; outside-Selection rows retain `missing-target`; insertion into a replaced row retains `ambiguous-insertion`.
6. `preserves strict in-token Selection rejection and unaffected pending bytes`:
   - A valid structural edit outside an existing table token passes all four-view guards, preserves that raw token byte-for-byte, produces exact accept/reject documents without nesting, and performs exactly one expected write.
   - A changed Selection strictly inside a pending table token reaches `in-token-selection` after one request, with no correction, freshness read, or native write.
   - An invalid outside-token composition rejects atomically with `table-structure-edit`, exactly two invalid-candidate requests, one correction callback, and zero freshness reads/writes; the original pending token remains unchanged.
7. `keeps stale and aborted structural candidates terminal`:
   - Full-note disk/editor mismatch and Selection captured-editor mismatch produce `STALE_NOTE_ERROR`, no third request, and zero writes.
   - Abort after a valid structural stream and abort during freshness produce no write and no candidate correction.

- [ ] **Step 4: Run the new integration tests to verify they fail**

Run:

```bash
npx vitest run tests/track-changes-compatibility.test.ts tests/markdown-edit-guards.test.ts tests/operation-edit-strategy.test.ts tests/request-coordinator.test.ts tests/selection-editor.test.ts
```

Expected: FAIL because structural Operations still reject, structural replacements still minimize, and prompts/diagnostics retain the old cell-only language. Existing exact anchor, writer, and in-token controls that already pass are characterization controls.

- [ ] **Step 5: Integrate the policy into compilation and guard ordering**

In `operation-edit-strategy.ts`:

1. Resolve and range-check all Operations before structural validation as today.
2. Build absolute guarded Operations and one `TableEditPlan` before compiling replacements.
3. Use whole-target emission only for changed structural replacements; retain the existing minimizer and no-op behavior elsewhere.
4. Attach actual `compiledText`, then validate Markdown and payload structure before `prepareCriticMarkupEdit`.

In `markdown-edit-guards.ts`:

1. Remove the old inline table loop and delegate to `findTableEditViolation`.
2. Evaluate fence/inline and table violations without changing request-order precedence: return the violation with the lowest one-based Operation number; on a tie retain fence/inline-before-table ordering.
3. Keep `findPayloadStructureViolation` after `findMarkdownEditViolation`, exactly as now.
4. Use the supplied plan or call `planTableEdits(fullText, operations)` for existing direct callers.

Update the public table message to the exact text in Step 2. Do not modify scanner, freshness, coordinators, writers, Operation types, or correction-loop code.

- [ ] **Step 6: Run focused and affected regression tests**

Run:

```bash
npx vitest run tests/table-edit-policy.test.ts tests/track-changes-compatibility.test.ts tests/markdown-edit-guards.test.ts tests/operation-edit-strategy.test.ts tests/request-coordinator.test.ts tests/selection-editor.test.ts
npx vitest run tests/critic-markup.test.ts tests/replacement-diff.test.ts tests/markdown-scanner.test.ts tests/edit-response.test.ts tests/edit-freshness.test.ts tests/note-writer.test.ts tests/request-isolation.test.ts tests/modification-controller.test.ts tests/selection-modal.test.ts tests/chat-view-public.test.ts
```

Expected: all PASS, including exact ten-fixture bytes, correction counts, strict pending-token behavior, and writer confinement.

- [ ] **Step 7: Run the complete local implementation gate**

Run:

```bash
npm test
npm run lint
npm run build
git diff --check
```

Expected: all exit 0. Record the actual test file/test totals for Stage 62; do not carry forward the baseline count.

- [ ] **Step 8: Commit compiler and writer integration**

```bash
git add src/table-edit-policy.ts src/markdown-edit-guards.ts src/operation-edit-strategy.ts src/critic-markup.ts tests/fixtures/table-operations.json tests/table-edit-policy.test.ts tests/critic-markup.test.ts tests/markdown-edit-guards.test.ts tests/operation-edit-strategy.test.ts tests/track-changes-compatibility.test.ts tests/request-coordinator.test.ts tests/selection-editor.test.ts
git commit -m "feat: enable guarded structural table Operations"
```

- [ ] **Step 9: Obtain independent spec, quality, and write/security reviews**

Use fresh reviewers for spec-compliance/quality and write/security. Supply the complete base-to-Task-2 diff and test evidence. The write/security review must trace each structural candidate through resolution, compilation, four-view validation, CriticMarkup validation, correction, freshness, and the appropriate writer; inspect no-op, abort, stale, pending-token, diagnostic privacy, and native Selection handoff. Fix every Critical/Important finding through the same implementer with failing regression evidence, rerun affected and full gates, commit fixes, and obtain clean scoped re-reviews before runtime work.

### Task 3: Real-Obsidian Structural Cards, Writer Evidence, and Stage 62

**Files:**
- Create ignored: `test_vault/emend-selection-chat-verify/table-operations.mjs`
- Modify ignored: `test_vault/emend-selection-chat-verify/verify.mjs`
- Create: `devel_docs/62-structural-table-operations.md`
- Test ignored: `test_vault/emend-selection-chat-verify/table-operations.mjs`
- Test fixtures: `tests/fixtures/table-operations.json`, `tests/fixtures/track-changes-compatibility.json`

**Interfaces:**
- Consumes: exact Operations and expected bytes from the two fixture catalogs; existing harness functions `runScenario`, `prepareFullNote`, `prepareSelection`, `submitReady`, `captureLog`, `waitForNote`, `noteText`, `pluginModifyCalls`, and `replaceCalls`; actual companion commands `track-changes:open-review-panel`, `track-changes:accept-change-at-cursor`, `track-changes:reject-change-at-cursor`, `track-changes:accept-all-changes`, and `track-changes:reject-all-changes`.
- Produces ignored `runTableOperationsSuite(context): Promise<void>` and `runTableOperationsFailingControl(check): void` in `table-operations.mjs`; `verify.mjs` supplies one context object containing the existing harness functions and CDP/writer/evidence helpers.
- Produces `--table-operations` and `--table-operations-failing-control` harness modes and `summary.json` fields for head, root/loaded hashes, `loadedBundleMatchedRoot`, companion version/commits/hashes, writer counts, structural failures, presentation observations, and limitations.

- [ ] **Step 1: Provision only ignored harness and verified companion assets**

From the PR09 worktree root:

```bash
cp -a /home/chang/Projects/obsidian-emend/.superpowers/worktrees/2-11-pr08-track-changes-compatibility/test_vault/emend-selection-chat-verify test_vault/
mkdir -p test_vault/emend-web-verify/tools
cp -a /home/chang/Projects/obsidian-emend/.superpowers/worktrees/2-11-pr08-track-changes-compatibility/test_vault/emend-web-verify/tools/obsidian test_vault/emend-web-verify/tools/
cp -a /home/chang/Projects/obsidian-emend/.superpowers/worktrees/2-11-pr08-track-changes-compatibility/test_vault/emend-web-verify/tools/xvfb test_vault/emend-web-verify/tools/
mkdir -p test_vault/.obsidian/plugins/track-changes
cp -a /home/chang/Projects/obsidian-emend/.superpowers/worktrees/2-11-pr08-track-changes-companion/.superpowers/release-download-2.4.0-emend.1/. test_vault/.obsidian/plugins/track-changes/
```

Add an asset-based companion provenance mode to the ignored harness. Set the non-baseline expected version to `2.4.0-emend.1`; verify the release manifest/assets directly instead of requiring the companion source checkout to remain at the implementation commit. Replace the inherited `companion-build-provenance-0b1a880.json` source-build/harness-hash assertion for this mode with explicit implementation/release commit and release-asset assertions; retain the original 2.3.0 baseline branch unchanged. Record the historical PR08 source-build provenance separately, including its old manifest version/hash, rather than presenting it as release-manifest provenance.

Assert in a preflight before launch:

- `test_vault/emend-web-verify/tools/obsidian/squashfs-root/AppRun` and `test_vault/emend-web-verify/tools/xvfb/usr/bin/Xvfb` exist and are executable.
- Companion manifest `id === 'track-changes'` and `version === '2.4.0-emend.1'`; its SHA-256 is `8feaf71ee243b58e1f12689ee6ffd159bb1d409a3fd77b197cc3b642a040d8a2`.
- Companion `main.js` SHA-256 is `ef94ed22468fcd5527e3502d93b547f2baadb3257c2840e29b1428912182ac5d`; `styles.css` SHA-256 is `054405ad2607ca8147f17d57a6bba476a9835ca4a5fd7052150b9c16f67b747d`.
- Only the fork Track Changes plugin is enabled in the isolated vault; BRAT is not required for this asset-based run.
- Provenance records implementation `0b1a8804c9b69a1193417ed94bcc0abf68708384` and release `dfefccbb7c373b6886bbd2965a132553f8946f4a`.
- The BRAT 2.2.0 installation result is cited only as historical PR08 installation evidence, not as a fresh PR09 BRAT run.

- [ ] **Step 2: Add the intentional harness failing control**

Implement `--table-operations-failing-control` with one deliberately false assertion, real process exit propagation, and matching bundle identity. Run:

```bash
node --check test_vault/emend-selection-chat-verify/verify.mjs
node --check test_vault/emend-selection-chat-verify/table-operations.mjs
EMEND_VERIFY_EVIDENCE_DIR="evidence-pr09-table-operations-failing-control" timeout --signal=TERM --kill-after=30s 300s node test_vault/emend-selection-chat-verify/verify.mjs --table-operations-failing-control
```

Expected: exit 1, zero passed scenarios, one intentional harness failure. Keep this separate from product and green-runtime totals.

- [ ] **Step 3: Implement focused real-runtime scenarios**

Implement `runTableOperationsSuite` with these named scenarios and assertions:

1. `compiler-fixture-parity`
   - Execute every selected non-CRLF PR09 table fixture through an actual loopback request in both Full-note and full-range Selection modes.
   - Assert request response content is the exact closed Operations JSON, request contains no tools, original note/Selection context is exact, and no credentials or headers enter request logs.
   - Full-note: exactly one guarded `vault.modify`, zero native replacements. Selection: exactly one native replacement at captured offsets, zero guarded writes.
   - Assert exact `emendAnnotated` editor and disk bytes, exact Accept All and Reject All bytes on reset copies, and exact change/card counts.
   - Use Source Mode and documented list-contained runtime variants where needed to prevent Obsidian’s table formatter from changing synthetic fixture bytes; record every variant explicitly.
2. `row-and-multicard-review`
   - Open actual fork review cards for append/interior insertion, deletion, replacement, column add/delete, delimiter replacement, and cross-cell replacement.
   - Deep-compare every old root with the complete document-wide all-rejected control and every new root with the complete all-accepted control, including table hierarchy, attributes, and text.
   - For each three-card per-row column case, assert both `track-changes:accept-all-changes` and `track-changes:reject-all-changes` exist and remain operable; complete their real confirmation controls and assert exact document bytes.
   - Assert `structuralFailures: []`; do not infer universal Live Preview or Reading compatibility.
3. `selection-native-undo-and-confinement`
   - Exercise narrower Selection append/interior row insertion and cross-cell replacement with prefix/suffix Unicode.
   - Assert native undo restores the complete original document and redo restores the exact annotated document.
   - An outside-Selection target makes two invalid-candidate requests, zero writes, and leaves every byte unchanged.
4. `atomic-correction-and-privacy`
   - Run the valid-plus-malformed first candidate followed by a valid correction in both modes; assert two same-provider requests, one correction, bounded private Operation/field/line diagnostics, one final write, and no first-candidate bytes.
   - Run two malformed candidates; assert two requests and zero writes.
   - Audit surfaces separately. Rejected raw candidates and correction feedback may occur only in the transient same-provider continuation and its synthetic request log. Require their absence from ready/schema-3 saves, chat DOM, screenshots, concise results, and artifacts designated as sanitized; rejected reasoning/summaries and request/source snapshots must also remain out of persistence and sanitized artifacts. Require no credentials or authorization headers in any retained log or evidence.
5. `stale-abort-no-op-crlf`
   - Exercise structural disk/captured-editor/secondary-editor divergence, wrong target, held-read Stop, and immediate Stop; all are terminal with no write and no correction.
   - Exercise `[]` and unchanged structural replacement; assert no freshness read or write.
   - Reproduce the inherited CRLF disk-versus-LF-editor divergence and assert exact stale failure with raw CRLF preservation. Do not claim open-editor CRLF success.
6. `source-reading-limits-and-bundle`
   - Record Source, cursor-outside/inside Live Preview, and supplementary Reading observations for each runtime family.
   - Preserve overall `presentationCompatible=false`, PR08 Reading accepted-equivalence false for 22/26 cases, cross-cell host-widget raw-markup limitation, per-row adjacent/token-touching cursor fallback, formatter variant limits, and closed-file-only CRLF companion evidence.
   - Assert no Emend Accept/Reject commands/buttons, separate Emend/companion manifests, and equal root/loaded Emend bundle hashes in every green summary.

- [ ] **Step 4: Build and run the focused PR09 runtime gate**

Run:

```bash
npm run build
EMEND_VERIFY_EVIDENCE_DIR="evidence-pr09-table-operations" timeout --signal=TERM --kill-after=30s 1800s node test_vault/emend-selection-chat-verify/verify.mjs --table-operations
```

Expected: exit 0; all focused scenarios pass; actual request/writer/card/byte/undo/privacy assertions are present; `loadedBundleMatchedRoot: true`; companion manifest and hash match Step 1.

- [ ] **Step 5: Run inherited real-runtime regression groups**

Use a fresh direct-child evidence directory for each command:

```bash
for group in track-changes-compatibility emend-authorship in-token-rejection stabilization modification-controller markdown-scanner edit-freshness edit-target-flow sessions; do
	EMEND_VERIFY_EVIDENCE_DIR="evidence-pr09-${group}" timeout --signal=TERM --kill-after=30s 1800s node test_vault/emend-selection-chat-verify/verify.mjs "--${group}" || exit 1
done
EMEND_VERIFY_EVIDENCE_DIR="evidence-pr09-default" timeout --signal=TERM --kill-after=30s 1800s node test_vault/emend-selection-chat-verify/verify.mjs
```

Expected: every command exits 0 with zero unexpected failed scenarios. The compatibility group uses the fork `2.4.0-emend.1`; inherited host/Reading/CRLF limitations remain documented rather than converted into broader claims.

- [ ] **Step 6: Create Stage 62 from observed evidence**

Create `devel_docs/62-structural-table-operations.md` with:

- Scope, base, production code head, exact module ownership, supported geometry, compilation rules, four-view validation, diagnostic/correction behavior, pending-token exclusion, and writer/freshness invariants.
- Exact selected fixture mapping, genuine RED/GREEN commands and observed totals, complete local gate, independent Task 1/2 review status, and focused/inherited runtime commands and observed totals.
- Companion fork repository, branch, prerelease, implementation/release commits, BRAT 2.2.0 installation evidence, exact bundle hashes, actual old/new card and Accept All/Reject All evidence.
- Environment actually exercised, request/note-byte/native-undo evidence, root/loaded bundle identity, persistence/privacy audit, intentional failing-control result, and negative evidence limits.
- Overall `presentationCompatible=false`; Reading, host-widget, cursor, formatter, CRLF, platform, physical-input, screen-reader, other-version, and real-provider limitations.
- Explicit exclusions: whole-table preference, PR10 lists/blockquotes, PR11 pending-card merging, general fenced-code tracking, image input, Mermaid, new writers/review UI, upstream compatibility, and release work.

Do not edit Stage 61 or copy historical totals into current ownership documents.

- [ ] **Step 7: Run evidence audits and commit Stage 62**

Run:

```bash
node --check test_vault/emend-selection-chat-verify/verify.mjs
node --check test_vault/emend-selection-chat-verify/table-operations.mjs
git diff --check
git status --short --ignored
```

Confirm every green summary has matching head/root/loaded identity, all runtime evidence is ignored, no provider/Obsidian/Xvfb processes remain, and no generated bundle or vault content is staged.

```bash
git add devel_docs/62-structural-table-operations.md
git commit -m "docs: record structural table Operations evidence"
```

- [ ] **Step 8: Obtain independent runtime and write/privacy evidence review**

A fresh reviewer must validate the actual summaries and artifacts against the claimed scenario matrix, fork provenance, writer counts, old/new DOM comparisons, Accept All/Reject All bytes, native undo, privacy audit, and stated limitations. Correct missing evidence or overclaims, rerun affected groups, update Stage 62 with observed results, and commit corrections before canonical documentation.

### Task 4: Current Ownership Documentation and Fork Compatibility Declaration

**Files:**
- Modify: `AGENTS.md`
- Modify: `docs/guides/editing-and-review.md`
- Modify: `INSTALLATION.md`
- Modify: `IMPLEMENTATION_PLAN.md`
- Modify: `ROADMAP.md`
- Modify as evidence requires: `devel_docs/62-structural-table-operations.md`
- Test ignored: `.superpowers/sdd/2026-12-28-pr09-table-operations/check-doc-links.mjs`

**Interfaces:**
- Consumes: Stage 62 current behavior and evidence; Stage 61 exact fixture history; actual fork prerelease identity.
- Produces: current contributor, architecture, user, and roadmap contracts for guarded structural table Operations; no historical-stage rewrite.

- [ ] **Step 1: Update contributor and architecture contracts**

In `AGENTS.md`:

- Add `table-edit-policy.ts` to the request-flow compiler/validation module list.
- State that the scanner remains lexical, the new module owns table-only structural policy/composition, and `markdown-edit-guards.ts` retains violation ordering and other Markdown guards.
- Replace the stale cell-only/PR09-blocked paragraph with guarded row, per-row column, delimiter, cross-cell, and minimized safe-cell behavior; exact four-view validation; fixed authorship; and unchanged writers/freshness/correction.
- Declare only fork prerelease `2.4.0-emend.1` and both supplied commits for the exercised structural-card surface. Preserve `presentationCompatible=false` and all PR08 limits.
- Link Stage 62 as the current structural-table record and Stage 61 as historical compatibility evidence.

In `IMPLEMENTATION_PLAN.md`:

- Add the focused policy to the architecture contract and stage index.
- Replace the stale Stage 61/PR09-blocked current-status prose with Stage 62 behavior and fork identity.
- Add item 62, `Guarded structural table Operations`, with exact four-view validation and preserved writer/review boundaries.

- [ ] **Step 2: Update the editing guide and roadmap**

In `docs/guides/editing-and-review.md`:

- Explain the supported structural Operations, per-row column requirement, same-row cross-cell limit, whole-table rejection, exact original anchors, atomic four-view validation, and minimized safe-cell behavior.
- Explain that Selection target confinement is unchanged: a column change whose required rows are outside the captured Selection fails.
- Identify fork prerelease `2.4.0-emend.1` as the only verified enhanced structural-card companion, installed separately; retain raw Source/Live Preview/Reading limitations and no Emend review UI or auto-install.
- Link Stage 62 alongside Stages 37/38/56/59/60/61.

In `INSTALLATION.md`:

- Distinguish the upstream community Track Changes baseline for legacy prose/safe-cell review from enhanced structural-card review.
- Identify `chliu1990/obsidian-track-changes` prerelease `2.4.0-emend.1` as the only verified structural-card companion. Explain separate BRAT installation using that fork/prerelease and disabling the official copy first because both use plugin ID `track-changes`; do not instruct users to run both.
- Preserve the no-bundling/no-auto-install boundary and the raw Source/Live Preview/Reading, cursor, formatter, CRLF, platform, and universal-presentation limitations. Link the editing guide for behavior and limitations.

In `ROADMAP.md`:

- Add a current-2.11 structural-table row linked to Stage 62 and keep `Refs #36` open for external-dependency/presentation limitations.
- Remove the PR09 blocker and retain PR10 list/blockquote and PR11 pending-card follow-up work as separate deferred scope.

- [ ] **Step 3: Run documentation content and history checks**

Create the ignored link/anchor audit script and run:

```bash
node .superpowers/sdd/2026-12-28-pr09-table-operations/check-doc-links.mjs AGENTS.md docs/guides/editing-and-review.md INSTALLATION.md IMPLEMENTATION_PLAN.md ROADMAP.md devel_docs/62-structural-table-operations.md
git diff --exit-code ab87743674c0b80b180d4000f617fec91893310a -- devel_docs/37-minimal-edit-ranges.md devel_docs/38-markdown-edit-safeguards.md devel_docs/56-edit-freshness.md devel_docs/57-markdown-scanner.md devel_docs/59-actionable-in-token-rejection.md devel_docs/60-emend-authorship.md devel_docs/61-track-changes-compatibility.md
git diff --check
```

Expected: every relative link and anchor resolves; historical stages have no diff; no whitespace errors. Search changed docs and reject any claim of upstream structural support, universal presentation compatibility, open-editor CRLF success, real-provider coverage, or PR10/PR11 enablement.

- [ ] **Step 4: Commit current documentation**

```bash
git add AGENTS.md docs/guides/editing-and-review.md INSTALLATION.md IMPLEMENTATION_PLAN.md ROADMAP.md devel_docs/62-structural-table-operations.md
git commit -m "docs: declare guarded structural table editing"
```

- [ ] **Step 5: Obtain independent documentation/factual review**

A fresh reviewer must compare every changed behavioral, compatibility, testing, and limitation claim with source and Stage 62 evidence. Require clean spec-compliance and factual-quality verdicts; fix discrepancies and rerun Step 3 before final verification.

### Task 5: Final Gates, Broad Write/Security Review, Runtime Confirmation, and PR Submission

**Files:**
- Modify only for verified review findings: affected source/tests/current docs
- Create ignored: `.superpowers/sdd/2026-12-28-pr09-table-operations/pr-body.md`
- Test: complete unit/static/runtime matrix

**Interfaces:**
- Consumes: all prior task commits, independent task verdicts, Stage 62, ignored harness, and verified fork assets.
- Produces: one submitted PR for human review. No merge or subsequent release/PR work.

- [ ] **Step 1: Run the full clean gate on the exact candidate head**

Run from the worktree root:

```bash
npm ci
npm test
npm run lint
npm run build
git diff --check
git diff --cached --check
```

Expected: all exit 0. Confirm package/lock/manifest/versions/CHANGELOG and workflow files are absent from the diff.

- [ ] **Step 2: Repeat focused and inherited real-runtime verification on the final bundle**

Use new evidence directories and the same commands as Task 3 Steps 4–5, prefixed `evidence-pr09-final-`. Include `--table-operations`, all nine inherited groups, and default mode. Run the intentional failing control separately and require exit 1.

Expected: all green groups exit 0 with zero unexpected failures; actual requests/writes/note bytes/native undo/cards/Accept All/Reject All remain exact; every green summary has `loadedBundleMatchedRoot: true` and companion `2.4.0-emend.1` with the verified asset hash. Update Stage 62 only if this produces new factual evidence, then commit and rerun affected gates.

- [ ] **Step 3: Perform final static and artifact audits**

Run:

```bash
node --check main.js
node --check test_vault/.obsidian/plugins/track-changes/main.js
node --check test_vault/emend-selection-chat-verify/verify.mjs
node --check test_vault/emend-selection-chat-verify/table-operations.mjs
git status --short --ignored
git diff --stat ab87743674c0b80b180d4000f617fec91893310a...HEAD
```

Confirm no generated `main.js`, source map, vault content, evidence, credential, local setting, or ignored harness file is tracked. Confirm the production diff contains no companion code, Emend Accept/Reject UI, additional writer, version metadata, PR10/PR11 feature, image, or Mermaid change.

- [ ] **Step 4: Obtain broad whole-PR and independent write/security review**

Dispatch fresh reviewers with the global PR09 requirements, this plan, complete `ab87743674c0b80b180d4000f617fec91893310a...HEAD` diff, test results, Stage 62, and final runtime summaries.

Require:

- Spec-compliance and code-quality verdicts across the whole PR.
- Independent write/security/privacy review of every new accepted geometry, cross-view composition, anchor/range boundary, diagnostic, correction path, pending-token exclusion, freshness call, writer call, and persistence surface.
- Explicit review of whole-table rejection, incomplete per-row columns, multi-table/multi-card candidates, Selection confinement, no-op/abort/stale behavior, and companion claim boundaries.

Resolve every Critical/Important finding through the original task implementer and scoped reviewer, rerun affected plus complete gates and runtime groups, and amend Stage 62 with actual evidence.

- [ ] **Step 5: Submit the focused PR**

Create `.superpowers/sdd/2026-12-28-pr09-table-operations/pr-body.md` containing:

- Summary of supported Operations and focused policy.
- Exact local gates and observed totals.
- Focused and inherited runtime groups, actual writer/card/byte/undo evidence, and root/loaded identity.
- Companion fork prerelease and both commits, BRAT evidence, and all compatibility/runtime limitations.
- Atomicity/correction/privacy/write-security review statement.
- Exclusions and `Refs #36`; do not use `Closes #36`.

Then run:

```bash
git push -u origin feature/2.11-pr09-table-operations
gh pr create --base main --head feature/2.11-pr09-table-operations --title "feat: add guarded structural table Operations" --body-file .superpowers/sdd/2026-12-28-pr09-table-operations/pr-body.md
gh pr checks --watch
```

Expected: PR created with CI green. Keep the SDD ledger open until all required independent reviews are clean.

- [ ] **Step 6: Stop at the human gate**

Report the PR URL, exact head, verification evidence, clean review verdicts, and remaining limitations. Do not merge, tag, publish, bump versions, post merge-dependent issue comments, close #36, or start PR10/PR11 automatically. Human feedback returns through the implementer/reviewer loop with affected and full gates rerun.

## Explicit Scope Exclusions and Evidence Limits

- No whole-table substitution preference, partial application, configurable retry, new Operation type, new writer, generalized direct writer, universal CommonMark parser, or global relaxation of table/fence/inline/payload/CriticMarkup guards.
- No PR10 complete-list/blockquote policy. Stage 61 list/blockquote fixtures remain compatibility fixtures only.
- No PR11 pending-card addressing or merging, implicit Accept/Reject, nested markup, or follow-up editing inside a pending token.
- No image-input feature, Mermaid generation/editing, documentation image changes, release metadata, tags, releases, merges, workflows, or external companion publication.
- Structural-card verification applies only to fork prerelease `2.4.0-emend.1` on the exercised surface. Released Track Changes 2.3.0 remains the legacy prose/safe-cell baseline; no upstream 2.4.0 or later-version structural compatibility is claimed.
- Overall presentation compatibility remains false. Reading accepted-equivalence remains false for 22/26 PR08 cases; cross-cell host widgets can expose raw delimiters, per-row cards can require adjacent/token-touching cursor fallback, and formatter variants do not establish top-level host coverage.
- CRLF unit composition and closed-file companion application evidence do not establish successful open-editor CRLF editing. Exact freshness normalization divergence remains fail-closed.
- Runtime evidence is limited to the recorded Linux/Obsidian/Xvfb/CDP environment, synthetic notes, loopback SSE, and dummy credentials. No real provider/account/paid call, Windows, macOS, mobile, physical input, screen reader, non-default theme, or unexercised Obsidian/companion version is claimed.
