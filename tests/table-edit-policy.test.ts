import { describe, expect, it } from 'vitest';
import {
	createEmendCriticMarkupToken,
	toAcceptView,
	toRejectView,
} from '../src/critic-markup';
import type { GuardedMarkdownOperation } from '../src/markdown-edit-guards';
import {
	findTableEditViolation,
	getTableReplacementMode,
	planTableEdits,
} from '../src/table-edit-policy';

const H2 = '| A | B |';
const D2 = '| --- | --- |';
const R1 = '| one | two |';
const R2 = '| keep | last |';
const TABLE = `${H2}\n${D2}\n${R1}\n`;
const H3 = '| A | B | C |';
const D3 = '| --- | --- | --- |';
const R3 = '| one | two | three |';
const TABLE3 = `${H3}\n${D3}\n${R3}\n`;

interface PendingHiddenCase {
	readonly label: string;
	readonly pending: string;
	readonly invalidText: string;
	readonly validOperation:
		| { readonly type: 'replace'; readonly target: string; readonly replacement: string }
		| { readonly type: 'insert'; readonly text: string };
}

const pendingHeader = `${createEmendCriticMarkupToken('substitution', `${H2}\n~>| Alpha | Beta |\n`)}${D2}\n${R1}\n`;
const pendingDelimiter = `${H2}\n${createEmendCriticMarkupToken('substitution', `${D2}\n~>| :--- | ---: |\n`)}${R1}\n`;
const pendingPerRow = `${createEmendCriticMarkupToken('substitution', `${H2}~>${H3}`)}\n${createEmendCriticMarkupToken('substitution', `${D2}~>${D3}`)}\n${createEmendCriticMarkupToken('substitution', `${R1}\n~>${R3}\n`)}`;
function pendingAdjacentInsertions(texts: readonly string[]): string {
	const header = createEmendCriticMarkupToken('substitution', `${H2}~>| Alpha | Beta |`);
	const delimiter = createEmendCriticMarkupToken('substitution', `${D2}~>| :--- | ---: |`);
	const insertions = texts.map((text) => createEmendCriticMarkupToken('insertion', text)).join('');
	return `${header}\n${delimiter}\n${R1}\n${insertions}\nAfter`;
}

function pendingBlockInsertion(text: string): string {
	return pendingAdjacentInsertions([text]);
}

const pendingHiddenCases: readonly PendingHiddenCase[] = [
	{
		label: 'pending header row',
		pending: `${pendingHeader}\nAfter`,
		invalidText: '| keep | last | extra |\n',
		validOperation: { type: 'replace', target: `${R1}\n`, replacement: '| first | second |\n' },
	},
	{
		label: 'pending delimiter row',
		pending: `${pendingDelimiter}\nAfter`,
		invalidText: '| keep | last | extra |\n',
		validOperation: { type: 'replace', target: `${R1}\n`, replacement: '| first | second |\n' },
	},
	{
		label: 'pending per-row header and delimiter cards',
		pending: `${pendingPerRow}\nAfter`,
		invalidText: '| keep | last |\n',
		validOperation: { type: 'insert', text: '| keep | last | added |\n' },
	},
];

function targetOperation(
	fullText: string,
	target: string,
	overrides: Partial<GuardedMarkdownOperation> = {},
): GuardedMarkdownOperation {
	const start = fullText.indexOf(target);
	if (start < 0) {
		throw new Error(`Missing test target: ${target}`);
	}
	return {
		operation: 1,
		operationType: 'remove',
		start,
		end: start + target.length,
		...overrides,
	};
}

function replaceOperation(
	fullText: string,
	target: string,
	replacement: string,
	operation = 1,
	compiledText?: string,
): GuardedMarkdownOperation {
	return targetOperation(fullText, target, {
		operation,
		operationType: 'replace',
		replacement,
		...(compiledText === undefined ? {} : { compiledText }),
	});
}

function wholeReplaceOperation(
	fullText: string,
	target: string,
	replacement: string,
	operation = 1,
): GuardedMarkdownOperation {
	return replaceOperation(
		fullText,
		target,
		replacement,
		operation,
		createEmendCriticMarkupToken('substitution', `${target}~>${replacement}`),
	);
}

function insertOperation(
	fullText: string,
	insertionPoint: number,
	text: string,
	operation = 1,
): GuardedMarkdownOperation {
	return {
		operation,
		operationType: 'insert',
		start: insertionPoint,
		end: insertionPoint,
		insertionPoint,
		text,
		compiledText: createEmendCriticMarkupToken('insertion', text),
	};
}

function expectTableViolation(
	fullText: string,
	operations: readonly GuardedMarkdownOperation[],
	operation: number,
	field?: 'anchor' | 'target' | 'text' | 'replacement' | 'comment',
): void {
	const violation = findTableEditViolation(planTableEdits(fullText, operations));
	expect(violation).toMatchObject({
		code: 'table-structure-edit',
		operation,
		...(field === undefined ? {} : { field }),
	});
}

describe('structural table edit policy', () => {
	it('classifies safe-cell replacements as minimized and structural replacements as whole-target', () => {
		const escaped = '| A | B |\n| --- | --- |\n| one \\| two |\n';
		const safeOperations = [
			replaceOperation(escaped, 'one', 'first'),
			replaceOperation(escaped, 'two', 'second', 2),
			replaceOperation(escaped, 'one \\| two', 'first \\| second', 3),
		];
		const safePlan = planTableEdits(escaped, safeOperations);
		expect(getTableReplacementMode(safePlan, 1)).toBe('minimized');
		expect(getTableReplacementMode(safePlan, 2)).toBe('minimized');
		expect(getTableReplacementMode(safePlan, 3)).toBe('minimized');
		expect(findTableEditViolation(safePlan)).toBeUndefined();

		const row = wholeReplaceOperation(TABLE, `${R1}\n`, '| first | second |\n');
		const delimiter = wholeReplaceOperation(TABLE, `${D2}\n`, '| :--- | ---: |\n');
		const crossCell = wholeReplaceOperation(TABLE, 'one | two', 'first | second');
		const column = [
			wholeReplaceOperation(TABLE, H2, H3),
			wholeReplaceOperation(TABLE, D2, D3, 2),
			wholeReplaceOperation(TABLE, `${R1}\n`, `${R3}\n`, 3),
		];
		for (const [operation, expected] of [
			[row, 'whole-target'],
			[delimiter, 'whole-target'],
			[crossCell, 'whole-target'],
			...column.map((candidate) => [candidate, 'whole-target'] as const),
		] as const) {
			const plan = planTableEdits(TABLE, [operation]);
			expect(getTableReplacementMode(plan, operation.operation)).toBe(expected);
		}
		expect(getTableReplacementMode(planTableEdits(TABLE, column), 2)).toBe('whole-target');
		expect(getTableReplacementMode(planTableEdits(TABLE, []), 99)).toBe('minimized');

		const unchanged = replaceOperation(TABLE, `${R1}\n`, `${R1}\n`);
		const unchangedPlan = planTableEdits(TABLE, [unchanged]);
		expect(getTableReplacementMode(unchangedPlan, 1)).toBe('minimized');
		expect(findTableEditViolation(unchangedPlan)).toBeUndefined();
	});

	it('accepts the PR08 row, per-row column, delimiter, and cross-cell geometries', () => {
		const interior = `${H2}\n${D2}\n${R1}\n${R2}\n`;
		const cases: Array<{
			name: string;
			fullText: string;
			operations: GuardedMarkdownOperation[];
		}> = [
			{
				name: 'append row',
				fullText: TABLE,
				operations: [insertOperation(TABLE, TABLE.length, '| middle | added |\n')],
			},
			{
				name: 'interior row',
				fullText: interior,
				operations: [insertOperation(interior, interior.indexOf(R2), '| middle | added |\n')],
			},
			{
				name: 'delete row',
				fullText: interior,
				operations: [targetOperation(interior, `${R1}\n`)],
			},
			{
				name: 'replace row',
				fullText: TABLE,
				operations: [wholeReplaceOperation(TABLE, `${R1}\n`, '| first | second |\n')],
			},
			{
				name: 'add one column per row',
				fullText: TABLE,
				operations: [
					wholeReplaceOperation(TABLE, H2, H3),
					wholeReplaceOperation(TABLE, D2, D3, 2),
					wholeReplaceOperation(TABLE, `${R1}\n`, `${R3}\n`, 3),
				],
			},
			{
				name: 'delete one column per row',
				fullText: TABLE3,
				operations: [
					wholeReplaceOperation(TABLE3, H3, H2),
					wholeReplaceOperation(TABLE3, D3, D2, 2),
					wholeReplaceOperation(TABLE3, `${R3}\n`, `${R1}\n`, 3),
				],
			},
			{
				name: 'replace delimiter',
				fullText: TABLE,
				operations: [wholeReplaceOperation(TABLE, `${D2}\n`, '| :--- | ---: |\n')],
			},
			{
				name: 'replace across cells',
				fullText: TABLE,
				operations: [wholeReplaceOperation(TABLE, 'one | two', 'first | second')],
			},
			{
				name: 'replace complete header',
				fullText: TABLE,
				operations: [wholeReplaceOperation(TABLE, `${H2}\n`, '| First | Second |\n')],
			},
			{
				name: 'insert immediately after delimiter',
				fullText: TABLE,
				operations: [insertOperation(TABLE, TABLE.indexOf(R1), '| middle | added |\n')],
			},
		];
		for (const { name, fullText, operations } of cases) {
			expect(findTableEditViolation(planTableEdits(fullText, operations)), name).toBeUndefined();
		}

		const quote = `> ${H2}\n> ${D2}\n> ${R1}\n`;
		expect(findTableEditViolation(planTableEdits(quote, [
			wholeReplaceOperation(quote, `> ${R1}\n`, '> | first | second |\n'),
		]))).toBeUndefined();

		const noOuterPipes = 'A | B\n--- | ---\none | two\n';
		expect(findTableEditViolation(planTableEdits(noOuterPipes, [
			wholeReplaceOperation(noOuterPipes, 'one | two\n', 'first | second\n'),
		]))).toBeUndefined();
	});

	it('rejects whole-table substitution and incomplete per-row column changes', () => {
		expectTableViolation(TABLE, [
			wholeReplaceOperation(TABLE, TABLE, TABLE3),
		], 1, 'target');
		expectTableViolation(TABLE3, [
			wholeReplaceOperation(TABLE3, TABLE3, TABLE),
		], 1, 'target');

		expectTableViolation(TABLE, [
			wholeReplaceOperation(TABLE, `${H2}\n`, `${H3}\n`),
		], 1, 'replacement');
		expectTableViolation(TABLE, [
			wholeReplaceOperation(TABLE, H2, H3),
			wholeReplaceOperation(TABLE, D2, D3, 2),
		], 1, 'replacement');
		expectTableViolation(TABLE, [
			wholeReplaceOperation(TABLE, H2, H3),
			wholeReplaceOperation(TABLE, D2, D3, 2),
			wholeReplaceOperation(TABLE, `${R1}\n`, '| one | two |\n', 3),
		], 1, 'replacement');
	});

	it('rejects short rows, malformed delimiters, mixed containers, and partial-row targets', () => {
		const short = `${H2}\n${D2}\n| one |\n`;
		expectTableViolation(short, [
			wholeReplaceOperation(short, `${H2}\n`, '| First | Second |\n'),
		], 1);
		expect(findTableEditViolation(planTableEdits(short, [
			replaceOperation(short, 'A', 'First'),
		]))).toBeUndefined();

		expectTableViolation(TABLE, [
			wholeReplaceOperation(TABLE, `${D2}\n`, '| --- | nope |\n'),
		], 1, 'replacement');

		const quote = `> ${H2}\n> ${D2}\n> ${R1}\n`;
		expectTableViolation(quote, [
			wholeReplaceOperation(quote, `> ${R1}\n`, `${R1}\n`),
		], 1, 'replacement');
		const list = `- ${H2}\n  ${D2}\n  ${R1}\n`;
		expectTableViolation(list, [
			wholeReplaceOperation(list, `  ${R1}\n`, `- ${R1}\n`),
		], 1, 'replacement');

		expectTableViolation(TABLE, [
			wholeReplaceOperation(TABLE, `one | two |\n`, 'first | second |\n'),
		], 1, 'target');
		expectTableViolation(TABLE, [
			wholeReplaceOperation(TABLE, '| one | two', '| first | second'),
		], 1, 'target');
		expectTableViolation(TABLE, [
			insertOperation(TABLE, TABLE.length, '| middle | added |'),
		], 1, 'text');
		const unterminated = `${H2}\n${D2}\n${R1}`;
		expectTableViolation(unterminated, [
			insertOperation(unterminated, unterminated.length, '| middle | added |'),
		], 1, 'text');

		const crlf = TABLE.replaceAll('\n', '\r\n');
		expectTableViolation(crlf, [
			insertOperation(crlf, crlf.length, '| middle | added |\n'),
		], 1, 'text');
	});

	it('validates original, annotated, accepted, and rejected compositions across multiple tables', () => {
		const second = '| X | Y |\n| --- | --- |\n| left | right |\n';
		const fullText = `${TABLE}\n${second}`;
		const operations = [
			insertOperation(fullText, TABLE.length, '| middle | added |\n'),
			replaceOperation(fullText, 'left', 'west', 2),
		];
		const plan = planTableEdits(fullText, operations);
		expect(findTableEditViolation(plan)).toBeUndefined();
		expect(getTableReplacementMode(plan, 2)).toBe('minimized');

		const malformedSecond = '| X | Y |\n| --- | --- |\n| left |\n';
		const malformed = `${TABLE}\n${malformedSecond}`;
		expectTableViolation(malformed, [
			insertOperation(malformed, TABLE.length, '| middle | added |\n'),
			wholeReplaceOperation(malformed, '| X | Y |\n', '| Ex | Why |\n', 2),
		], 2);
	});

	it('preserves escaped pipes, Unicode UTF-16 offsets, CRLF, and EOF token boundaries', () => {
		const unicode = '| Café \\| 茶 | Cafe\u0301 |\n| --- | --- |\n| 值🙂 | e\u0301 |\n';
		const emoji = replaceOperation(unicode, '值🙂', '茶🙂');
		const decomposed: GuardedMarkdownOperation = {
			operation: 2,
			operationType: 'replace',
			start: 44,
			end: 46,
			replacement: 'e\u0301!',
		};
		expect(emoji).toMatchObject({ start: 38, end: 41 });
		expect(decomposed).toMatchObject({ start: 44, end: 46 });
		expect(findTableEditViolation(planTableEdits(unicode, [emoji, decomposed]))).toBeUndefined();

		const odd = '| A |\n| --- |\n| one \\| two |\n';
		const even = '| A | B |\n| --- | --- |\n| one \\\\| two |\n';
		expect(findTableEditViolation(planTableEdits(odd, [
			replaceOperation(odd, 'one \\| two', 'first \\| second'),
		]))).toBeUndefined();
		expect(findTableEditViolation(planTableEdits(even, [
			replaceOperation(even, 'one \\\\', 'first \\\\'),
		]))).toBeUndefined();

		const crlf = TABLE.replaceAll('\n', '\r\n');
		const target = `${R1}\r\n`;
		const replacement = '| first | second |\r\n';
		const compiledText = createEmendCriticMarkupToken(
			'substitution',
			`${target}~>${replacement}`,
		);
		expect(compiledText.endsWith('| first | second |\r\n~~}')).toBe(true);
		expect(compiledText.endsWith('~~}\n')).toBe(false);
		const annotated = `${crlf.slice(0, -target.length)}${compiledText}`;
		expect(toAcceptView(annotated)).toBe(`${H2}\r\n${D2}\r\n${replacement}`);
		expect(toRejectView(annotated)).toBe(crlf);
		expect(findTableEditViolation(planTableEdits(crlf, [
			replaceOperation(crlf, target, replacement, 1, compiledText),
		]))).toBeUndefined();
	});

	it('rejects invalid actual compiledText even when the declared Operation looks safe', () => {
		const target = `${R1}\n`;
		const replacement = '| first | second |\n';
		const extraPipe = createEmendCriticMarkupToken(
			'substitution',
			`${target}~>| first | second | extra |\n`,
		);
		expectTableViolation(TABLE, [
			replaceOperation(TABLE, target, replacement, 1, extraPipe),
		], 1, 'replacement');

		const droppedEnding = createEmendCriticMarkupToken(
			'substitution',
			`${target}~>| first | second |`,
		);
		expectTableViolation(TABLE, [
			replaceOperation(TABLE, target, replacement, 1, droppedEnding),
		], 1, 'replacement');
	});

	it('returns the first table violation in request order', () => {
		const fullText = `${TABLE}\n${TABLE}`;
		const first = wholeReplaceOperation(fullText, 'one | two', 'first | second | extra');
		const second = wholeReplaceOperation(
			fullText,
			`${D2}\n`,
			'| --- | nope |\n',
			3,
		);
		expect(findTableEditViolation(planTableEdits(fullText, [second]))).toEqual({
			code: 'table-structure-edit',
			operation: 3,
			operationType: 'replace',
			field: 'replacement',
			line: 2,
		});
		expect(findTableEditViolation(planTableEdits(fullText, [first, second]))).toEqual({
			code: 'table-structure-edit',
			operation: 1,
			operationType: 'replace',
			field: 'replacement',
			line: 3,
		});
	});

	it('validates safe-cell tables structurally when any candidate Operation is structural', () => {
		const malformedSecond = '| X | Y |\n| --- | --- |\n| left |\n';
		const fullText = `${TABLE}\n${malformedSecond}`;
		const operations = [
			insertOperation(fullText, TABLE.length, '| middle | added |\n'),
			replaceOperation(fullText, 'left', 'west', 2),
		];
		expectTableViolation(fullText, operations, 2);
	});

	it('validates actual safe-cell row compositions in mixed structural groups', () => {
		const comment = targetOperation(TABLE, 'two', {
			operation: 2,
			operationType: 'comment',
			comment: 'benign',
			compiledText: `two${createEmendCriticMarkupToken('comment', 'bad | pipe')}`,
		});
		const operations = [
			insertOperation(TABLE, TABLE.length, '| middle | added |\n'),
			comment,
		];
		expectTableViolation(TABLE, operations, 2, 'comment');
	});

	it('returns an earlier structural violation before a later safe-cell violation in one table', () => {
		const operations = [
			wholeReplaceOperation(TABLE, `${D2}\n`, '| --- | nope |\n'),
			replaceOperation(TABLE, 'one', 'bad | pipe', 2),
		];
		expectTableViolation(TABLE, operations, 1, 'replacement');
	});

	it.each([
		{
			label: 'structural geometry',
			operation: wholeReplaceOperation(
				'| A | B |\n| --- | --- |\n| one | two |\n| {++pending | two |\n\n++} after',
				'| one | two |\n',
				'| first | second | extra |\n',
			),
		},
		{
			label: 'safe-cell payload',
			operation: replaceOperation(
				'| A | B |\n| --- | --- |\n| one | two |\n| {++pending | two |\n\n++} after',
				'one',
				'bad | pipe',
			),
		},
		{
			label: 'per-row completeness',
			operation: wholeReplaceOperation(
				'| A | B |\n| --- | --- |\n| one | two |\n| {++pending | two |\n\n++} after',
				'| A | B |',
				'| A | B | C |',
			),
		},
		{
			label: 'compiled-token geometry',
			operation: replaceOperation(
				'| A | B |\n| --- | --- |\n| one | two |\n| {++pending | two |\n\n++} after',
				'| one | two |\n',
				'| first | second |\n',
				1,
				createEmendCriticMarkupToken(
					'substitution',
					'| one | two |\n~>| first | second | extra |\n',
				),
			),
		},
	])('rejects $label across a pre-existing table-boundary token', ({ operation }) => {
		const fullText = '| A | B |\n| --- | --- |\n| one | two |\n| {++pending | two |\n\n++} after';
		expectTableViolation(fullText, [operation], 1);
	});

	it('rejects an inconsistent accepted table across a pre-existing boundary token', () => {
		const fullText = '| A | B |\n| --- | --- |\n| one | two |\n| {++pending | two |\n\n++} after';
		expectTableViolation(fullText, [
			wholeReplaceOperation(fullText, '| A | B |', '| A | B | C |'),
			wholeReplaceOperation(fullText, '| --- | --- |', '| --- | --- | --- |', 2),
			wholeReplaceOperation(fullText, '| one | two |\n', '| one | two | three | four |\n', 3),
		], 1, 'replacement');
	});

	it.each([
		{
			label: 'table end',
			fullText: '| A | B |\n| --- | --- |\n| one | two |\n| pending | {~~two~>two |\n\n~~} |',
			target: '| one | two |\n',
		},
		{
			label: 'table start',
			fullText: '{~~before\n| ~>before\n| ~~}A | B |\n| --- | --- |\n| one | two |\n| pending | two |\n',
			target: '| one | two |\n',
		},
	])('validates a structural edit outside a token crossing the $label', ({
		fullText,
		target,
	}) => {
		expect(findTableEditViolation(planTableEdits(fullText, [
			wholeReplaceOperation(fullText, target, target.replace('one', 'first').replace('two', 'second')),
		]))).toBeUndefined();
	});

	it.each([
		{
			label: 'accepted table at table end',
			fullText: '| A | B |\n| --- | --- |\n| one | two |\n| pending | {~~two |~>two\n\n~~}',
			target: '| one | two |\n',
		},
		{
			label: 'rejected table at table end',
			fullText: '| A | B |\n| --- | --- |\n| one | two |\n| pending | {~~two~>two |\n\n~~} after',
			target: '| one | two |\n',
		},
		{
			label: 'accepted table at table start',
			fullText: '{~~before\n~>before\n| ~~}A | B |\n--- | --- |\none | two |\npending | two |\n',
			target: 'one | two |\n',
		},
		{
			label: 'rejected table at table start',
			fullText: '{~~before\n| ~>before\n~~}A | B |\n--- | --- |\none | two |\npending | two |\n',
			target: 'one | two |\n',
		},
	])('rejects a malformed $label using actual token semantics', ({
		fullText,
		target,
	}) => {
		expectTableViolation(fullText, [
			wholeReplaceOperation(fullText, target, target.replace('one', 'first').replace('two', 'second')),
		], 1);
	});

	it('retains outside-token violations when a later Operation is strictly nested', () => {
		const fullText = '| A | B |\n| --- | --- |\n| {~~one~>uno~~} | two |\n| keep | last |\n';
		const operations = [
			wholeReplaceOperation(fullText, '| keep | last |\n', '| kept | final | extra |\n'),
			replaceOperation(fullText, 'one', 'bad | pipe', 2),
		];
		expectTableViolation(fullText, operations, 1, 'replacement');
	});

	it('binds projected tables to source identity when token semantics replace table membership', () => {
		const fullText = '{~~A | B~>A B~~}\n| --- | --- |\n| a | b |\n\n| H | I |\n| ---- | ---- |\n| one | two |\n\n| C | D |\n{~~nope~>| --- | --- |~~}\n| c | d |';
		const operations = [
			wholeReplaceOperation(fullText, '| H | I |', '| H | I | J |'),
			wholeReplaceOperation(fullText, '| ---- | ---- |', '| ---- | ---- | ---- |', 2),
			wholeReplaceOperation(fullText, '| one | two |\n', '| one | two | three | four |\n', 3),
		];
		expectTableViolation(fullText, operations, 1, 'replacement');
	});

	it('rejects source-table disappearance when a crossing region exposes an unrelated table', () => {
		const fullText = '{~~A | B~>A B~~}\n--- | ---\none | two\nC | D\n{++--- | ---++}\nc | d {++\n\n++}';
		expectTableViolation(fullText, [
			wholeReplaceOperation(fullText, 'one | two\n', 'first | second\n'),
		], 1, 'replacement');
	});

	it('allows direct header replacement while the source table remains in a crossing region', () => {
		const fullText = 'A | B\n--- | ---\none | two\nC | D\n{++--- | ---++}\nc | d {++\n\n++}';
		expect(findTableEditViolation(planTableEdits(fullText, [
			wholeReplaceOperation(fullText, 'A | B\n', 'Alpha | Beta\n'),
		]))).toBeUndefined();
	});

	it('retains an outside projection violation before a strictly nested Operation', () => {
		const fullText = '| A | B |\n| --- | --- |\n| {~~one~>uno~~} | two |\n| keep | last |\n| pending | {~~two~>two |\n\n~~} after';
		const operations = [
			wholeReplaceOperation(fullText, '| keep | last |\n', '| kept | final |\n'),
			replaceOperation(fullText, 'one', 'bad | pipe', 2),
		];
		expectTableViolation(fullText, operations, 1, 'replacement');
	});

	it.each(pendingHiddenCases)('rejects an invalid accepted row after a $label', ({
		pending,
		invalidText,
	}) => {
		expectTableViolation(pending, [
			insertOperation(pending, pending.indexOf('\nAfter'), invalidText),
		], 1, 'text');
	});

	it.each(pendingHiddenCases)('preserves a valid outside-token structural edit after a $label', (testCase) => {
		const { pending, validOperation } = testCase;
		const operation = validOperation.type === 'replace'
			? wholeReplaceOperation(pending, validOperation.target, validOperation.replacement)
			: insertOperation(pending, pending.indexOf('\nAfter'), validOperation.text);
		const plan = planTableEdits(pending, [operation]);
		expect(getTableReplacementMode(plan, 1)).toBe('whole-target');
		expect(findTableEditViolation(plan)).toBeUndefined();
	});

	it('accepts a valid append at a zero-length rejected insertion boundary', () => {
		const pendingInsertion = createEmendCriticMarkupToken('insertion', '| added | row | three |\n');
		const pending = `${pendingPerRow}${pendingInsertion}\nAfter`;
		const plan = planTableEdits(pending, [
			insertOperation(pending, pending.indexOf('\nAfter'), '| keep | last | added |\n'),
		]);
		expect(getTableReplacementMode(plan, 1)).toBe('whole-target');
		expect(findTableEditViolation(plan)).toBeUndefined();
	});

	it('rejects an invalid-width append at a zero-length rejected insertion boundary', () => {
		const pendingInsertion = createEmendCriticMarkupToken('insertion', '| added | row | three |\n');
		const pending = `${pendingPerRow}${pendingInsertion}\nAfter`;
		expectTableViolation(pending, [
			insertOperation(pending, pending.indexOf('\nAfter'), '| keep | last |\n'),
		], 1, 'text');
	});

	it.each(['# Heading\n', '\nParagraph after table.\n'])('accepts independent row replacement before pending block content %j', (block) => {
		const pending = pendingBlockInsertion(block);
		expect(findTableEditViolation(planTableEdits(pending, [
			wholeReplaceOperation(pending, `${R1}\n`, '| first | second |\n'),
		]))).toBeUndefined();
	});

	it.each([
		['# Heading\n', '| outside | row |\n'],
		['| outside | row |\n', '# Heading\n'],
		['# Heading\n', '| outside | row | extra |\n'],
	])('accepts independent row replacement across ordered adjacent insertions %j', (...blocks) => {
		const pending = pendingAdjacentInsertions(blocks);
		expect(findTableEditViolation(planTableEdits(pending, [
			wholeReplaceOperation(pending, `${R1}\n`, '| first | second |\n'),
		]))).toBeUndefined();
	});

	it('defers invalid pending-token compositions to CriticMarkup validation', () => {
		const fullText = '| A | B |\n| --- | --- |\n| {~~one~>uno~~} | two |\n';
		const nested = replaceOperation(
			fullText,
			'one',
			'first',
			1,
			createEmendCriticMarkupToken('substitution', 'one~>first'),
		);
		expect(findTableEditViolation(planTableEdits(fullText, [nested]))).toBeUndefined();
	});
});
