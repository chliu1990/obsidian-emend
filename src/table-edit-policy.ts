import {
	createEmendCriticMarkupToken,
	parseCriticMarkup,
	prepareCriticMarkupEdit,
	toAcceptView,
	toRejectView,
} from './critic-markup';
import {
	isMarkdownBlockStart,
	isMarkdownEscaped,
	markdownLineNumberAt,
	scanMarkdown,
	scanMarkdownEditStructure,
	splitMarkdownTableRow,
	type MarkdownContainerOpening,
	type MarkdownLine,
	type MarkdownRange,
	type MarkdownTable,
	type MarkdownTableRow,
} from './markdown-scanner';
import type {
	GuardedMarkdownOperation,
	MarkdownEditViolation,
} from './markdown-edit-guards';

export type TableReplacementMode = 'minimized' | 'whole-target';

export interface TableEditPlan {
	readonly fullText: string;
	readonly operations: readonly GuardedMarkdownOperation[];
	readonly tables: readonly MarkdownTable[];
	readonly replacementModes: ReadonlyMap<number, TableReplacementMode>;
}

type TableOperationKind =
	| 'outside'
	| 'unchanged'
	| 'safe-cell'
	| 'row-insert'
	| 'row-remove'
	| 'row-replace'
	| 'delimiter-replace'
	| 'per-row-replace'
	| 'cross-cell-replace'
	| 'invalid';

interface ProjectedOperationSource {
	readonly fullText: string;
	readonly lines: readonly MarkdownLine[];
	readonly operation: GuardedMarkdownOperation;
	readonly table: MarkdownTable;
	readonly row?: MarkdownTableRow;
}

interface ClassifiedTableOperation {
	readonly operation: GuardedMarkdownOperation;
	readonly kind: TableOperationKind;
	readonly table?: MarkdownTable;
	readonly row?: MarkdownTableRow;
	readonly field?: MarkdownEditViolation['field'];
	readonly source?: ProjectedOperationSource;
	readonly originalOperation?: GuardedMarkdownOperation;
}

interface ProjectionToken {
	readonly start: number;
	readonly end: number;
	readonly projectedStart: number;
	readonly rejectedLength: number;
	readonly insertion: boolean;
	readonly content: string;
}

interface ProjectionSegment {
	readonly projectedStart: number;
	readonly projectedEnd: number;
	readonly rawStart: number;
	readonly rawEnd: number;
	readonly containerStart: number;
	readonly containerEnd: number;
}

interface RejectedProjection {
	readonly original: string;
	readonly fullText: string;
	readonly lines: readonly MarkdownLine[];
	readonly tables: readonly MarkdownTable[];
	readonly tokens: readonly ProjectionToken[];
	readonly segments: readonly ProjectionSegment[];
	readonly rawTables: Map<MarkdownTable, MarkdownTable>;
}

interface PlanAnalysis {
	readonly lines: readonly MarkdownLine[];
	readonly classifications: ReadonlyMap<GuardedMarkdownOperation, ClassifiedTableOperation>;
	readonly groups: ReadonlyMap<MarkdownTable, readonly ClassifiedTableOperation[]>;
	readonly requestOrder: ReadonlyMap<GuardedMarkdownOperation, number>;
}

interface TableComposition {
	readonly original: string;
	readonly annotated: string;
	readonly accepted: string;
	readonly rejected: string;
	readonly startMarker: string;
	readonly endMarker: string;
	readonly delimiterMarker: string;
	readonly containedEnd: boolean;
}

interface TableRows {
	readonly header: MarkdownTableRow;
	readonly delimiter: MarkdownTableRow;
	readonly body: readonly MarkdownTableRow[];
	readonly all: readonly MarkdownTableRow[];
}

interface RowProfile {
	readonly cellCount: number;
	readonly leadingOuterPipe: boolean;
	readonly trailingOuterPipe: boolean;
	readonly blockStart: boolean;
	readonly indentedCodeStart: boolean;
	readonly container: string;
	readonly ending: string;
}

interface OperationViolation {
	readonly classified: ClassifiedTableOperation;
	readonly field: MarkdownEditViolation['field'];
}

const planAnalyses = new WeakMap<TableEditPlan, PlanAnalysis>();

export function planTableEdits(
	fullText: string,
	operations: readonly GuardedMarkdownOperation[],
): TableEditPlan {
	const scan = scanMarkdown(fullText);
	const { tables } = scanMarkdownEditStructure(scan);
	const replacementModes = new Map<number, TableReplacementMode>();
	const classifications = new Map<GuardedMarkdownOperation, ClassifiedTableOperation>();
	const groups = new Map<MarkdownTable, ClassifiedTableOperation[]>();
	const requestOrder = new Map<GuardedMarkdownOperation, number>();
	const rejected = operations.length > 0 ? createRejectedProjection(fullText) : undefined;

	for (const [index, operation] of operations.entries()) {
		let classified = classifyOperation(fullText, tables, scan.lines, operation);
		if (classified.kind === 'outside' && rejected) {
			classified = classifyRejectedOperation(rejected, operation) ?? classified;
		}
		classifications.set(operation, classified);
		requestOrder.set(operation, index);
		replacementModes.set(
			operation.operation,
			isStructural(classified) ? 'whole-target' : 'minimized',
		);
		if (classified.table && classified.kind !== 'invalid' && classified.kind !== 'unchanged') {
			const group = groups.get(classified.table) ?? [];
			group.push(classified);
			groups.set(classified.table, group);
		}
	}

	const plan: TableEditPlan = { fullText, operations, tables, replacementModes };
	planAnalyses.set(plan, {
		lines: scan.lines,
		classifications,
		groups,
		requestOrder,
	});
	return plan;
}

export function getTableReplacementMode(
	plan: TableEditPlan,
	operationNumber: number,
): TableReplacementMode {
	return plan.replacementModes.get(operationNumber) ?? 'minimized';
}

export function findTableEditViolation(
	plan: TableEditPlan,
): MarkdownEditViolation | undefined {
	const analysis = planAnalyses.get(plan) ?? analyzeExistingPlan(plan);
	const violations: OperationViolation[] = [];
	for (const classified of analysis.classifications.values()) {
		if (classified.kind === 'invalid') {
			violations.push({
				classified,
				field: classified.field ?? defaultField(classified.operation),
			});
		}
	}
	for (const group of analysis.groups.values()) {
		const violation = validateTableGroup(plan, analysis, group);
		if (violation) {
			violations.push(violation);
		}
	}
	violations.sort((left, right) =>
		(analysis.requestOrder.get(left.classified.operation) ?? 0) -
		(analysis.requestOrder.get(right.classified.operation) ?? 0)
	);
	const first = violations[0];
	if (!first) {
		return undefined;
	}
	const operation = first.classified.operation;
	return {
		code: 'table-structure-edit',
		operation: operation.operation,
		operationType: operation.operationType,
		field: first.field,
		line: markdownLineNumberAt(
			analysis.lines,
			operation.operationType === 'insert'
				? operation.insertionPoint ?? operation.start
				: operation.start,
		),
	};
}

function analyzeExistingPlan(plan: TableEditPlan): PlanAnalysis {
	const rebuilt = planTableEdits(plan.fullText, plan.operations);
	const analysis = planAnalyses.get(rebuilt);
	if (!analysis) {
		throw new Error('Unable to analyze table edit plan.');
	}
	planAnalyses.set(plan, analysis);
	return analysis;
}

function createRejectedProjection(fullText: string): RejectedProjection | undefined {
	try {
		const tokens = parseCriticMarkup(fullText);
		const projectedTokens: ProjectionToken[] = [];
		const segments: ProjectionSegment[] = [];
		let rawCursor = 0;
		let projectedCursor = 0;
		const addSegment = (
			rawStart: number,
			rawEnd: number,
			containerStart: number,
			containerEnd: number,
		) => {
			if (rawEnd === rawStart) {
				return;
			}
			const projectedEnd = projectedCursor + rawEnd - rawStart;
			segments.push({
				projectedStart: projectedCursor,
				projectedEnd,
				rawStart,
				rawEnd,
				containerStart,
				containerEnd,
			});
			projectedCursor = projectedEnd;
		};
		for (const token of tokens) {
			addSegment(rawCursor, token.start, rawCursor, token.start);
			const rejected = toRejectView(token.raw);
			projectedTokens.push({
				start: token.start,
				end: token.end,
				projectedStart: projectedCursor,
				rejectedLength: rejected.length,
				insertion: token.type === 'insertion',
				content: token.content,
			});
			if (rejected.length > 0) {
				const contentOffset = token.raw.indexOf(token.content);
				if (contentOffset < 0) {
					return undefined;
				}
				addSegment(
					token.start + contentOffset,
					token.start + contentOffset + rejected.length,
					token.start,
					token.end,
				);
			}
			rawCursor = token.end;
		}
		addSegment(rawCursor, fullText.length, rawCursor, fullText.length);
		const rejectedText = toRejectView(fullText);
		if (projectedCursor !== rejectedText.length) {
			return undefined;
		}
		const scan = scanMarkdown(rejectedText);
		const { tables } = scanMarkdownEditStructure(scan);
		return {
			original: fullText,
			fullText: rejectedText,
			lines: scan.lines,
			tables,
			tokens: projectedTokens,
			segments,
			rawTables: new Map(),
		};
	} catch {
		return undefined;
	}
}

function classifyRejectedOperation(
	projection: RejectedProjection,
	operation: GuardedMarkdownOperation,
): ClassifiedTableOperation | undefined {
	const projectedOperation = projectOperation(projection, operation);
	if (!projectedOperation) {
		return undefined;
	}
	const classified = classifyOperation(
		projection.fullText,
		projection.tables,
		projection.lines,
		projectedOperation,
	);
	if (classified.kind === 'outside') {
		return undefined;
	}
	const projectedTable = classified.table;
	if (!projectedTable) {
		return { operation, kind: 'invalid', field: defaultField(operation) };
	}
	const table = rawCompositionTable(projection, projectedTable);
	if (!table) {
		return { operation, kind: 'invalid', field: defaultField(operation) };
	}
	return {
		...classified,
		operation,
		table,
		source: {
			fullText: projection.fullText,
			lines: projection.lines,
			operation: projectedOperation,
			table: projectedTable,
			...(classified.row ? { row: classified.row } : {}),
		},
	};
}

function projectOperation(
	projection: RejectedProjection,
	operation: GuardedMarkdownOperation,
): GuardedMarkdownOperation | undefined {
	const start = projectedOffset(projection, operation.start);
	const end = projectedOffset(projection, operation.end);
	const insertionPoint = operation.insertionPoint === undefined
		? undefined
		: projectedOffset(projection, operation.insertionPoint);
	if (
		start === undefined ||
		end === undefined ||
		(operation.insertionPoint !== undefined && insertionPoint === undefined) ||
		projection.original.slice(operation.start, operation.end) !== projection.fullText.slice(start, end)
	) {
		return undefined;
	}
	return {
		...operation,
		start,
		end,
		...(insertionPoint === undefined ? {} : { insertionPoint }),
	};
}

function projectedOffset(
	projection: RejectedProjection,
	offset: number,
): number | undefined {
	let removed = 0;
	for (const token of projection.tokens) {
		if (offset > token.start && offset < token.end) {
			return undefined;
		}
		if (offset <= token.start) {
			break;
		}
		removed += token.end - token.start - token.rejectedLength;
	}
	return offset - removed;
}

function rawCompositionTable(
	projection: RejectedProjection,
	table: MarkdownTable,
): MarkdownTable | undefined {
	const cached = projection.rawTables.get(table);
	if (cached) {
		return cached;
	}
	const start = rawOffset(projection, table.start, 'start');
	const end = rawOffset(projection, table.end, 'end', table);
	const header = rawCompositionRow(projection, table.header);
	const delimiterStart = rawOffset(projection, table.delimiter.start, 'start');
	const delimiterEnd = rawOffset(projection, table.delimiter.end, 'end');
	const body = table.body.map((row) => rawCompositionRow(projection, row));
	if (
		start === undefined ||
		end === undefined ||
		!header ||
		delimiterStart === undefined ||
		delimiterEnd === undefined ||
		body.some((row) => !row)
	) {
		return undefined;
	}
	const rawTable: MarkdownTable = {
		...table,
		start,
		end,
		header,
		delimiter: {
			...table.delimiter,
			start: delimiterStart,
			end: delimiterEnd,
		},
		body: body as MarkdownTableRow[],
	};
	projection.rawTables.set(table, rawTable);
	return rawTable;
}

function rawCompositionRow(
	projection: RejectedProjection,
	row: MarkdownTableRow,
): MarkdownTableRow | undefined {
	const start = rawOffset(projection, row.start, 'start');
	const end = rawOffset(projection, row.end, 'end');
	const contentStart = rawOffset(projection, row.contentStart, 'start');
	const contentEnd = rawOffset(projection, row.contentEnd, 'end');
	const cells = row.cells.map((cell) => ({
		start: rawOffset(projection, cell.start, 'start'),
		end: rawOffset(projection, cell.end, 'end'),
	}));
	if (
		start === undefined ||
		end === undefined ||
		contentStart === undefined ||
		contentEnd === undefined ||
		cells.some((cell) => cell.start === undefined || cell.end === undefined)
	) {
		return undefined;
	}
	return {
		start,
		end,
		contentStart,
		contentEnd,
		cells: cells as MarkdownRange[],
	};
}

function rawOffset(
	projection: RejectedProjection,
	offset: number,
	direction: 'start' | 'end',
	table?: MarkdownTable,
): number | undefined {
	if (direction === 'end' && table) {
		let insertionEnd: number | undefined;
		for (const token of projection.tokens) {
			if (!token.insertion || token.rejectedLength !== 0 || token.projectedStart !== offset) {
				continue;
			}
			if (!isTableContinuationInsertion(projection, token, table)) {
				break;
			}
			insertionEnd = token.end;
		}
		if (insertionEnd !== undefined) {
			return insertionEnd;
		}
	}
	for (const segment of projection.segments) {
		if (offset < segment.projectedStart || offset > segment.projectedEnd) {
			continue;
		}
		if (offset === segment.projectedStart) {
			return segment.containerStart;
		}
		if (offset === segment.projectedEnd) {
			return segment.containerEnd;
		}
		return segment.rawStart + offset - segment.projectedStart;
	}
	return undefined;
}

function isTableContinuationInsertion(
	projection: RejectedProjection,
	token: ProjectionToken,
	table: MarkdownTable,
): boolean {
	const inserted = parseSingleRow(token.content);
	const header = getRowProfile(projection.fullText, table.header, projection.lines);
	if (!inserted || !header) {
		return false;
	}
	const previous = table.body[table.body.length - 1] ?? tableRowFromDelimiter(table, projection.lines);
	const requiredEnding = projection.fullText.slice(previous.contentEnd, previous.end);
	if (!requiredEnding || inserted.line.ending !== requiredEnding) {
		return false;
	}
	const insertedProfile = profileForSingleRow(token.content, inserted.line);
	return (
		insertedProfile.cellCount > 1 ||
		insertedProfile.leadingOuterPipe ||
		insertedProfile.trailingOuterPipe
	) && sameRowIdentity(insertedProfile, header);
}

function classifyOperation(
	fullText: string,
	tables: readonly MarkdownTable[],
	lines: readonly MarkdownLine[],
	operation: GuardedMarkdownOperation,
): ClassifiedTableOperation {
	const touched = tables.filter((table) => touchesTable(operation, table));
	const table = touched[0];
	if (!table) {
		return { operation, kind: 'outside' };
	}
	if (touched.length > 1) {
		return { operation, kind: 'invalid', table, field: defaultField(operation) };
	}
	if (
		operation.operationType === 'replace' &&
		fullText.slice(operation.start, operation.end) === (operation.replacement ?? '')
	) {
		return { operation, kind: 'unchanged', table };
	}

	if (operation.operationType === 'insert') {
		const point = operation.insertionPoint;
		if (
			point !== undefined &&
			(point === operation.start || point === operation.end) &&
			isBodyRowBoundary(table, point)
		) {
			return { operation, kind: 'row-insert', table };
		}
	}

	const safeRow = [table.header, ...table.body].find((row) =>
		row.cells.some((cell) => contains(cell, operation))
	);
	const anchorCell = safeRow?.cells.find((cell) => contains(cell, operation));
	if (safeRow && anchorCell && (
		operation.operationType !== 'insert' ||
		(operation.insertionPoint !== undefined && inside(operation.insertionPoint, anchorCell))
	)) {
		return { operation, kind: 'safe-cell', table, row: safeRow };
	}

	if (operation.operationType === 'insert') {
		return { operation, kind: 'invalid', table, field: 'anchor' };
	}
	if (operation.operationType === 'remove') {
		const row = table.body.find((candidate) => sameRange(operation, candidate));
		return row
			? { operation, kind: 'row-remove', table, row }
			: { operation, kind: 'invalid', table, field: 'target' };
	}
	if (operation.operationType !== 'replace') {
		return { operation, kind: 'invalid', table, field: defaultField(operation) };
	}

	if (sameRange(operation, table.delimiter)) {
		return { operation, kind: 'delimiter-replace', table };
	}
	const completeRow = [table.header, ...table.body].find((row) => sameRange(operation, row));
	if (completeRow) {
		return { operation, kind: 'row-replace', table, row: completeRow };
	}
	const contentOnlyRow = [table.header, tableRowFromDelimiter(table, lines)].find((row) =>
		row && operation.start === row.start && operation.end === row.contentEnd
	);
	if (contentOnlyRow) {
		return { operation, kind: 'per-row-replace', table, row: contentOnlyRow };
	}
	const crossCellRow = [table.header, ...table.body].find((row) =>
		isCrossCellTarget(fullText, row, operation)
	);
	return crossCellRow
		? { operation, kind: 'cross-cell-replace', table, row: crossCellRow }
		: { operation, kind: 'invalid', table, field: 'target' };
}

function validateTableGroup(
	plan: TableEditPlan,
	analysis: PlanAnalysis,
	group: readonly ClassifiedTableOperation[],
): OperationViolation | undefined {
	const first = group[0];
	const table = first?.table;
	if (!first || !table) {
		return undefined;
	}
	const independentGroup = withoutStrictlyNestedOperations(plan.fullText, group);
	const firstIndependent = independentGroup[0];
	if (!firstIndependent) {
		return undefined;
	}
	const validationGroup = independentGroup.map(projectedValidationOperation);
	const validationFirst = validationGroup[0];
	const validationTable = validationFirst?.table;
	if (!validationFirst || !validationTable) {
		return undefined;
	}
	const validationText = firstIndependent.source?.fullText ?? plan.fullText;
	const validationLines = firstIndependent.source?.lines ?? analysis.lines;
	const compositionOperations = withoutStrictlyNestedOperations(
		plan.fullText,
		[...analysis.classifications.values()],
	).map((classified) => classified.operation);
	const composition = composeTable(plan, table, compositionOperations);
	const structural = independentGroup.filter((candidate) => isStructural(candidate));
	const validationStructural = validationGroup.filter((candidate) => isStructural(candidate));
	const firstStructural = structural[0] ?? firstIndependent;
	const violations: OperationViolation[] = [];

	for (const classified of independentGroup) {
		if (classified.kind !== 'safe-cell') {
			continue;
		}
		const payloadField = getPayloadField(classified.operation);
		if (payloadField && hasTableStructureCharacters(classified.operation[payloadField] ?? '')) {
			violations.push({ classified, field: payloadField });
		}
	}
	const safeRowViolation = validateSafeRows(validationText, validationGroup);
	if (safeRowViolation) {
		violations.push(safeRowViolation);
	}

	const candidateHasStructural = [...analysis.classifications.values()].some(isStructural);
	if (structural.length === 0 && !candidateHasStructural) {
		return earliestViolation(violations, analysis);
	}

	const originalRows = getOriginalTableRows(validationLines, validationTable);
	const originalHeader = getRowProfile(validationText, originalRows.header, validationLines);
	if (!originalHeader || !validateOriginalTable(validationText, validationLines, originalRows)) {
		violations.push({
			classified: firstStructural,
			field: payloadOrTarget(firstStructural.operation),
		});
		return earliestViolation(violations, analysis);
	}

	for (const classified of validationStructural) {
		if (!hasAllowlistedTokenGeometry(validationText, classified)) {
			violations.push({ classified, field: payloadOrTarget(classified.operation) });
		}
	}

	const perRow = structural.some((classified) => classified.kind === 'per-row-replace');
	if (perRow && !hasCompletePerRowReplacements(originalRows, validationStructural)) {
		violations.push({ classified: firstStructural, field: 'replacement' });
	}
	for (const classified of validationStructural) {
		const violation = validateStructuralOperation(
			validationText,
			originalRows,
			classified,
			perRow,
			originalHeader,
		);
		if (violation) {
			violations.push(violation);
		}
	}

	if (!composition) {
		return earliestViolation(violations, analysis);
	}
	if (
		!validateProjectedTable(
			composition.accepted,
			originalHeader,
			composition.startMarker,
			composition.endMarker,
			composition.delimiterMarker,
			composition.containedEnd,
		) ||
		!validateProjectedTable(
			composition.rejected,
			originalHeader,
			composition.startMarker,
			composition.endMarker,
			composition.delimiterMarker,
			composition.containedEnd,
		)
	) {
		violations.push({
			classified: firstStructural,
			field: payloadOrTarget(firstStructural.operation),
		});
	}
	return earliestViolation(violations, analysis);
}

function projectedValidationOperation(
	classified: ClassifiedTableOperation,
): ClassifiedTableOperation {
	const source = classified.source;
	if (!source) {
		return classified;
	}
	return {
		...classified,
		originalOperation: classified.operation,
		operation: {
			...source.operation,
			...(classified.operation.compiledText === undefined
				? {}
				: { compiledText: classified.operation.compiledText }),
		},
		table: source.table,
		...(source.row ? { row: source.row } : {}),
	};
}

function earliestViolation(
	violations: readonly OperationViolation[],
	analysis: PlanAnalysis,
): OperationViolation | undefined {
	return violations.map((violation) => ({
		...violation,
		classified: violation.classified.originalOperation
			? {
				...violation.classified,
				operation: violation.classified.originalOperation,
			}
			: violation.classified,
	})).sort((left, right) =>
		(analysis.requestOrder.get(left.classified.operation) ?? 0) -
		(analysis.requestOrder.get(right.classified.operation) ?? 0)
	)[0];
}

function withoutStrictlyNestedOperations(
	fullText: string,
	group: readonly ClassifiedTableOperation[],
): readonly ClassifiedTableOperation[] {
	let tokens;
	try {
		tokens = parseCriticMarkup(fullText);
	} catch {
		return group;
	}
	return group.filter(({ operation }) => {
		const start = compiledOperationStart(operation);
		const end = operation.operationType === 'insert' ? start : operation.end;
		return !tokens.some((token) => start > token.start && end < token.end);
	});
}

function composeTable(
	plan: TableEditPlan,
	table: MarkdownTable,
	operations: readonly GuardedMarkdownOperation[],
): TableComposition | undefined {
	let tokens;
	try {
		tokens = parseCriticMarkup(plan.fullText);
	} catch {
		return undefined;
	}
	let regionStart = table.start;
	let regionEnd = table.end;
	for (const token of tokens) {
		if (
			(token.start < table.end && token.end > table.end) ||
			(token.start < table.start && token.end > table.start)
		) {
			regionStart = Math.min(regionStart, token.start);
			regionEnd = Math.max(regionEnd, token.end);
		}
	}
	const compiledTexts = new Map<GuardedMarkdownOperation, string>();
	for (const operation of operations) {
		const start = compiledOperationStart(operation);
		const end = operation.operationType === 'insert' ? start : operation.end;
		compiledTexts.set(
			operation,
			operation.compiledText ?? fallbackCompiledText(
				operation,
				plan.fullText.slice(start, end),
			),
		);
	}
	const annotated = annotateFullText(plan.fullText, operations, compiledTexts);
	let markerBase = `EMEND_TABLE_REGION_${table.start}_${table.end}`;
	while (annotated.includes(markerBase)) {
		markerBase = `${markerBase}_X`;
	}
	const startMarker = `${markerBase}_START`;
	const endMarker = `${markerBase}_END`;
	const delimiterMarker = `${markerBase}_DELIMITER`;
	const annotatedStart = annotatedOffset(operations, regionStart, false, compiledTexts);
	const annotatedEnd = annotatedOffset(operations, regionEnd, true, compiledTexts);
	const annotatedDelimiter = annotatedOffset(operations, table.delimiter.start, false, compiledTexts);
	let marked = `${annotated.slice(0, annotatedEnd)}${endMarker}${annotated.slice(annotatedEnd)}`;
	marked = `${marked.slice(0, annotatedDelimiter)}${delimiterMarker}${marked.slice(annotatedDelimiter)}`;
	marked = `${marked.slice(0, annotatedStart)}${startMarker}${marked.slice(annotatedStart)}`;
	return prepareTableComposition(
		plan.fullText,
		annotated,
		marked,
		startMarker,
		endMarker,
		delimiterMarker,
		regionEnd === table.end,
	);
}

function annotatedOffset(
	operations: readonly GuardedMarkdownOperation[],
	boundary: number,
	includeAtBoundary: boolean,
	compiledTexts: ReadonlyMap<GuardedMarkdownOperation, string>,
): number {
	let offset = boundary;
	for (const operation of operations) {
		const start = compiledOperationStart(operation);
		if (start > boundary || (!includeAtBoundary && start === boundary)) {
			continue;
		}
		const end = operation.operationType === 'insert' ? start : operation.end;
		const compiledText = compiledTexts.get(operation) ?? '';
		offset += compiledText.length - (end - start);
	}
	return offset;
}

function annotateFullText(
	original: string,
	operations: readonly GuardedMarkdownOperation[],
	compiledTexts: ReadonlyMap<GuardedMarkdownOperation, string>,
): string {
	let annotated = original;
	const ordered = operations.slice().sort((left, right) =>
		compiledOperationStart(right) - compiledOperationStart(left) ||
		right.operation - left.operation
	);
	for (const operation of ordered) {
		const start = compiledOperationStart(operation);
		const end = operation.operationType === 'insert' ? start : operation.end;
		const compiledText = compiledTexts.get(operation) ?? '';
		annotated = `${annotated.slice(0, start)}${compiledText}${annotated.slice(end)}`;
	}
	return annotated;
}

function prepareTableComposition(
	original: string,
	annotated: string,
	marked: string,
	startMarker: string,
	endMarker: string,
	delimiterMarker: string,
	containedEnd: boolean,
): TableComposition | undefined {
	try {
		prepareCriticMarkupEdit(original, annotated);
		return {
			original,
			annotated,
			accepted: toAcceptView(marked),
			rejected: toRejectView(marked),
			startMarker,
			endMarker,
			delimiterMarker,
			containedEnd,
		};
	} catch {
		return undefined;
	}
}

function fallbackCompiledText(
	operation: GuardedMarkdownOperation,
	target: string,
): string {
	switch (operation.operationType) {
		case 'insert':
			return createEmendCriticMarkupToken('insertion', operation.text ?? '');
		case 'remove':
			return createEmendCriticMarkupToken('deletion', target);
		case 'replace':
			return createEmendCriticMarkupToken(
				'substitution',
				`${target}~>${operation.replacement ?? ''}`,
			);
		case 'comment':
			return `${target}${createEmendCriticMarkupToken('comment', operation.comment ?? '')}`;
	}
}

function hasAllowlistedTokenGeometry(
	fullText: string,
	classified: ClassifiedTableOperation,
): boolean {
	const operation = classified.operation;
	const target = fullText.slice(operation.start, operation.end);
	const compiledText = operation.compiledText ?? fallbackCompiledText(operation, target);
	let tokens;
	try {
		tokens = parseCriticMarkup(compiledText);
	} catch {
		return false;
	}
	const token = tokens[0];
	if (!token || tokens.length !== 1 || token.start !== 0 || token.end !== compiledText.length) {
		return false;
	}
	const expectedType = operation.operationType === 'insert'
		? 'insertion'
		: operation.operationType === 'remove'
			? 'deletion'
			: 'substitution';
	if (
		token.type !== expectedType ||
		token.raw !== createEmendCriticMarkupToken(expectedType, token.content)
	) {
		return false;
	}
	switch (operation.operationType) {
		case 'insert':
			return token.content === (operation.text ?? '');
		case 'remove':
			return token.content === target;
		case 'replace':
			return token.oldText === target && token.newText === (operation.replacement ?? '');
		case 'comment':
			return false;
	}
}

function validateSafeRows(
	fullText: string,
	group: readonly ClassifiedTableOperation[],
): OperationViolation | undefined {
	const rows = new Map<MarkdownTableRow, ClassifiedTableOperation[]>();
	for (const classified of group) {
		if (classified.kind !== 'safe-cell' || !classified.row) {
			continue;
		}
		const operations = rows.get(classified.row) ?? [];
		operations.push(classified);
		rows.set(classified.row, operations);
	}
	for (const [row, operations] of rows) {
		if (!preservesTableRowStructure(fullText, row, operations)) {
			const first = operations[0];
			if (first) {
				return { classified: first, field: payloadOrTarget(first.operation) };
			}
		}
	}
	return undefined;
}

function preservesTableRowStructure(
	fullText: string,
	row: MarkdownTableRow,
	group: readonly ClassifiedTableOperation[],
): boolean {
	const original = fullText.slice(row.start, row.contentEnd);
	let annotated = original;
	const ordered = group.slice().sort((left, right) =>
		compiledOperationStart(right.operation) - compiledOperationStart(left.operation) ||
		right.operation.operation - left.operation.operation
	);
	for (const classified of ordered) {
		const operation = classified.operation;
		const start = compiledOperationStart(operation) - row.start;
		const end = operation.operationType === 'insert' ? start : operation.end - row.start;
		const target = original.slice(start, end);
		const compiledText = operation.compiledText ?? fallbackCompiledText(operation, target);
		annotated = `${annotated.slice(0, start)}${compiledText}${annotated.slice(end)}`;
	}
	try {
		const contentStart = row.contentStart - row.start;
		const originalSignature = tableRowViewSignature(original, contentStart);
		return [annotated, toAcceptView(annotated), toRejectView(annotated), original].every((candidate) =>
			tableRowViewSignature(candidate, contentStart) === originalSignature
		);
	} catch {
		return true;
	}
}

function preservesCrossCellRowStructure(
	fullText: string,
	row: MarkdownTableRow,
	classified: ClassifiedTableOperation,
): boolean {
	const operation = classified.operation;
	const original = fullText.slice(row.start, row.contentEnd);
	const start = operation.start - row.start;
	const end = operation.end - row.start;
	const target = original.slice(start, end);
	const compiledText = operation.compiledText ?? fallbackCompiledText(operation, target);
	const annotated = `${original.slice(0, start)}${compiledText}${original.slice(end)}`;
	try {
		const contentStart = row.contentStart - row.start;
		const originalSignature = tableRowViewSignature(original, contentStart);
		return [toAcceptView(annotated), toRejectView(annotated)].every((candidate) =>
			tableRowViewSignature(candidate, contentStart) === originalSignature
		);
	} catch {
		return true;
	}
}

function validateStructuralOperation(
	fullText: string,
	rows: TableRows,
	classified: ClassifiedTableOperation,
	perRow: boolean,
	headerProfile: RowProfile,
): OperationViolation | undefined {
	switch (classified.kind) {
		case 'row-insert':
			return validateRowInsertion(fullText, rows, classified, headerProfile);
		case 'row-replace':
		case 'delimiter-replace':
		case 'per-row-replace':
			return validateRowReplacement(fullText, classified, perRow);
		case 'cross-cell-replace':
			if (
				(classified.operation.replacement ?? '').match(/[\r\n]/) ||
				!classified.row ||
				!preservesCrossCellRowStructure(fullText, classified.row, classified)
			) {
				return { classified, field: 'replacement' };
			}
			return undefined;
		default:
			return undefined;
	}
}

function validateRowInsertion(
	fullText: string,
	rows: TableRows,
	classified: ClassifiedTableOperation,
	headerProfile: RowProfile,
): OperationViolation | undefined {
	const operation = classified.operation;
	const point = operation.insertionPoint;
	const inserted = parseSingleRow(operation.text ?? '');
	if (point === undefined || !inserted) {
		return { classified, field: 'text' };
	}
	const following = rows.body.find((row) => row.start === point);
	const previous = following
		? rows.body[rows.body.indexOf(following) - 1] ?? rows.delimiter
		: rows.body[rows.body.length - 1] ?? rows.delimiter;
	const followingEnding = following
		? fullText.slice(following.contentEnd, following.end)
		: '';
	const previousEnding = previous
		? fullText.slice(previous.contentEnd, previous.end)
		: '';
	const requiredEnding = followingEnding || previousEnding;
	if (!requiredEnding || inserted.line.ending !== requiredEnding) {
		return { classified, field: 'text' };
	}
	if (!following && previous && !previousEnding) {
		return { classified, field: 'text' };
	}
	const insertedProfile = profileForSingleRow(operation.text ?? '', inserted.line);
	if (
		(!classified.source && insertedProfile.cellCount !== headerProfile.cellCount) ||
		!sameRowIdentity(insertedProfile, headerProfile)
	) {
		return { classified, field: 'text' };
	}
	return undefined;
}

function validateRowReplacement(
	fullText: string,
	classified: ClassifiedTableOperation,
	perRow: boolean,
): OperationViolation | undefined {
	const operation = classified.operation;
	const target = fullText.slice(operation.start, operation.end);
	const original = parseSingleRow(target);
	const replacement = parseSingleRow(operation.replacement ?? '');
	if (!original || !replacement || original.line.ending !== replacement.line.ending) {
		return { classified, field: 'replacement' };
	}
	const originalProfile = profileForSingleRow(target, original.line);
	const replacementProfile = profileForSingleRow(operation.replacement ?? '', replacement.line);
	if (
		!sameRowIdentity(originalProfile, replacementProfile) ||
		(!perRow && originalProfile.cellCount !== replacementProfile.cellCount)
	) {
		return { classified, field: 'replacement' };
	}
	if (
		(classified.kind === 'delimiter-replace' || classified.kind === 'per-row-replace') &&
		classified.row?.start !== classified.table?.header.start &&
		!isDelimiterRow(operation.replacement ?? '', replacement.row)
	) {
		return { classified, field: 'replacement' };
	}
	if (classified.kind === 'delimiter-replace') {
		const header = classified.table?.header;
		if (!perRow && header && replacement.row.cells.length !== header.cells.length) {
			return { classified, field: 'replacement' };
		}
	}
	return undefined;
}

function hasCompletePerRowReplacements(
	rows: TableRows,
	structural: readonly ClassifiedTableOperation[],
): boolean {
	return rows.all.every((row, index) => {
		const matches = structural.filter((classified) =>
			classified.row && sameRange(classified.row, row)
		);
		if (matches.length !== 1) {
			return false;
		}
		return index < 2
			? matches[0]?.kind === 'per-row-replace'
			: matches[0]?.kind === 'row-replace';
	});
}

function getOriginalTableRows(
	lines: readonly MarkdownLine[],
	table: MarkdownTable,
): TableRows {
	const delimiter = tableRowFromDelimiter(table, lines);
	return {
		header: table.header,
		delimiter,
		body: table.body,
		all: [table.header, delimiter, ...table.body],
	};
}

function validateOriginalTable(
	fullText: string,
	lines: readonly MarkdownLine[],
	rows: TableRows,
): boolean {
	const header = getRowProfile(fullText, rows.header, lines);
	if (!header || !isDelimiterRow(fullText, rows.delimiter)) {
		return false;
	}
	return rows.all.every((row) => {
		const profile = getRowProfile(fullText, row, lines);
		return profile?.cellCount === header.cellCount && sameRowIdentity(profile, header);
	});
}

function validateProjectedTable(
	text: string,
	originalHeader: RowProfile,
	startMarker: string,
	endMarker: string,
	delimiterMarker: string,
	containedEnd: boolean,
): boolean {
	const markerStart = text.indexOf(startMarker);
	const markerEnd = text.indexOf(endMarker);
	const markerDelimiter = text.indexOf(delimiterMarker);
	if (
		markerStart < 0 ||
		markerDelimiter < markerStart + startMarker.length ||
		markerEnd < markerDelimiter + delimiterMarker.length ||
		markerStart !== text.lastIndexOf(startMarker) ||
		markerEnd !== text.lastIndexOf(endMarker) ||
		markerDelimiter !== text.lastIndexOf(delimiterMarker)
	) {
		return false;
	}
	const unmarked = `${text.slice(0, markerStart)}${text.slice(markerStart + startMarker.length, markerDelimiter)}${text.slice(markerDelimiter + delimiterMarker.length, markerEnd)}${text.slice(markerEnd + endMarker.length)}`;
	const contentStart = markerStart;
	const contentEnd = markerEnd - startMarker.length - delimiterMarker.length;
	const delimiterStart = markerDelimiter - startMarker.length;
	const scan = scanMarkdown(unmarked);
	const { tables } = scanMarkdownEditStructure(scan);
	const candidates = tables.filter((table) =>
		table.start >= contentStart && table.start < contentEnd
	);
	const table = candidates[0];
	if (
		!table ||
		candidates.length !== 1 ||
		(containedEnd && table.end !== contentEnd) ||
		delimiterStart < table.delimiter.start ||
		delimiterStart >= table.delimiter.end
	) {
		return false;
	}
	const rows = getOriginalTableRows(scan.lines, table);
	const projectedHeader = getRowProfile(unmarked, rows.header, scan.lines);
	if (!projectedHeader || !isDelimiterRow(unmarked, rows.delimiter)) {
		return false;
	}
	return rows.all.every((row) => {
		const profile = getRowProfile(unmarked, row, scan.lines);
		return profile?.cellCount === projectedHeader.cellCount && sameRowIdentity(profile, originalHeader);
	});
}

function getRowProfile(
	text: string,
	row: MarkdownTableRow,
	lines: readonly MarkdownLine[],
): RowProfile | undefined {
	const line = lines.find((candidate) => candidate.start === row.start);
	if (!line) {
		return undefined;
	}
	return createRowProfile(text, row, line.container, line.ending);
}

function profileForSingleRow(text: string, line: MarkdownLine): RowProfile {
	return createRowProfile(text, tableRowFromLine(line), line.container, line.ending);
}

function createRowProfile(
	text: string,
	row: MarkdownTableRow,
	container: MarkdownContainerOpening,
	ending: string,
): RowProfile {
	const content = text.slice(row.start, row.contentEnd);
	const contentStart = row.contentStart - row.start;
	let trimmedStart = contentStart;
	while (content[trimmedStart] === ' ' || content[trimmedStart] === '\t') {
		trimmedStart += 1;
	}
	let trimmedEnd = content.length;
	while (trimmedEnd > trimmedStart && (content[trimmedEnd - 1] === ' ' || content[trimmedEnd - 1] === '\t')) {
		trimmedEnd -= 1;
	}
	return {
		cellCount: row.cells.length,
		leadingOuterPipe: content[trimmedStart] === '|' && !isMarkdownEscaped(content, trimmedStart),
		trailingOuterPipe: trimmedEnd > trimmedStart && content[trimmedEnd - 1] === '|' && !isMarkdownEscaped(content, trimmedEnd - 1),
		blockStart: isMarkdownBlockStart(content.slice(contentStart)),
		indentedCodeStart: /^ {4}/.test(content.slice(contentStart)) || content[contentStart] === '\t',
		container: JSON.stringify(container.segments),
		ending,
	};
}

function sameRowIdentity(left: RowProfile, right: RowProfile): boolean {
	return left.leadingOuterPipe === right.leadingOuterPipe &&
		left.trailingOuterPipe === right.trailingOuterPipe &&
		left.blockStart === right.blockStart &&
		left.indentedCodeStart === right.indentedCodeStart &&
		left.container === right.container;
}

function tableRowViewSignature(text: string, contentStart: number): string {
	const cellCount = splitMarkdownTableRow(text, contentStart).length;
	let trimmedStart = contentStart;
	while (text[trimmedStart] === ' ' || text[trimmedStart] === '\t') {
		trimmedStart += 1;
	}
	let trimmedEnd = text.length;
	while (trimmedEnd > trimmedStart && (text[trimmedEnd - 1] === ' ' || text[trimmedEnd - 1] === '\t')) {
		trimmedEnd -= 1;
	}
	return JSON.stringify({
		cellCount,
		leadingOuterPipe: text[trimmedStart] === '|' && !isMarkdownEscaped(text, trimmedStart),
		trailingOuterPipe: trimmedEnd > trimmedStart && text[trimmedEnd - 1] === '|' && !isMarkdownEscaped(text, trimmedEnd - 1),
		blockStart: isMarkdownBlockStart(text.slice(contentStart)),
		indentedCodeStart: /^ {4}/.test(text.slice(contentStart)) || text[contentStart] === '\t',
	});
}

function parseSingleRow(text: string): { line: MarkdownLine; row: MarkdownTableRow } | undefined {
	const scan = scanMarkdown(text);
	const line = scan.lines[0];
	if (!line || scan.lines.length !== 1 || line.end !== text.length) {
		return undefined;
	}
	return { line, row: tableRowFromLine(line) };
}

function tableRowFromDelimiter(
	table: MarkdownTable,
	lines: readonly MarkdownLine[],
): MarkdownTableRow {
	const line = lines.find((candidate) => candidate.start === table.delimiter.start);
	if (!line) {
		throw new Error('Table delimiter line is missing.');
	}
	return tableRowFromLine(line);
}

function tableRowFromLine(line: MarkdownLine): MarkdownTableRow {
	return {
		start: line.start,
		end: line.end,
		contentStart: line.start + line.container.contentStart,
		contentEnd: line.contentEnd,
		cells: splitMarkdownTableRow(line.text, line.container.contentStart).map((cell) => ({
			start: line.start + cell.start,
			end: line.start + cell.end,
		})),
	};
}

function isDelimiterRow(text: string, row: MarkdownTableRow): boolean {
	return row.cells.length > 0 && row.cells.every((cell) =>
		/^:?-+:?$/.test(text.slice(cell.start, cell.end).trim())
	);
}

function isCrossCellTarget(
	fullText: string,
	row: MarkdownTableRow,
	operation: GuardedMarkdownOperation,
): boolean {
	if (operation.start < row.contentStart || operation.end > row.contentEnd) {
		return false;
	}
	const content = fullText.slice(row.start, row.contentEnd);
	const contentStart = row.contentStart - row.start;
	let trimmedStart = contentStart;
	while (content[trimmedStart] === ' ' || content[trimmedStart] === '\t') {
		trimmedStart += 1;
	}
	let trimmedEnd = content.length;
	while (trimmedEnd > trimmedStart && (content[trimmedEnd - 1] === ' ' || content[trimmedEnd - 1] === '\t')) {
		trimmedEnd -= 1;
	}
	const outerPipes = new Set<number>();
	if (content[trimmedStart] === '|' && !isMarkdownEscaped(content, trimmedStart)) {
		outerPipes.add(row.start + trimmedStart);
	}
	if (trimmedEnd > trimmedStart && content[trimmedEnd - 1] === '|' && !isMarkdownEscaped(content, trimmedEnd - 1)) {
		outerPipes.add(row.start + trimmedEnd - 1);
	}
	let separatorCount = 0;
	for (let index = operation.start; index < operation.end; index += 1) {
		if (fullText[index] !== '|' || isMarkdownEscaped(fullText, index)) {
			continue;
		}
		if (outerPipes.has(index)) {
			return false;
		}
		separatorCount += 1;
	}
	return separatorCount > 0;
}

function isBodyRowBoundary(table: MarkdownTable, point: number): boolean {
	return table.body.some((row) => row.start === point) ||
		(point === table.end && table.body.length > 0) ||
		(point === table.delimiter.end && table.body.length === 0);
}

function touchesTable(operation: GuardedMarkdownOperation, table: MarkdownTable): boolean {
	return intersects(operation, table) ||
		(operation.operationType === 'insert' && inside(operation.insertionPoint, table));
}

function isStructural(classified: ClassifiedTableOperation): boolean {
	return classified.kind === 'row-insert' ||
		classified.kind === 'row-remove' ||
		classified.kind === 'row-replace' ||
		classified.kind === 'delimiter-replace' ||
		classified.kind === 'per-row-replace' ||
		classified.kind === 'cross-cell-replace';
}

function compiledOperationStart(operation: GuardedMarkdownOperation): number {
	return operation.operationType === 'insert'
		? operation.insertionPoint ?? operation.start
		: operation.start;
}

function getPayloadField(
	operation: GuardedMarkdownOperation,
): 'text' | 'replacement' | 'comment' | undefined {
	switch (operation.operationType) {
		case 'insert':
			return 'text';
		case 'replace':
			return 'replacement';
		case 'comment':
			return 'comment';
		case 'remove':
			return undefined;
	}
}

function payloadOrTarget(operation: GuardedMarkdownOperation): MarkdownEditViolation['field'] {
	return getPayloadField(operation) ?? defaultField(operation);
}

function defaultField(operation: GuardedMarkdownOperation): MarkdownEditViolation['field'] {
	return operation.operationType === 'insert' ? 'anchor' : 'target';
}

function hasTableStructureCharacters(text: string): boolean {
	if (text.includes('\r') || text.includes('\n')) {
		return true;
	}
	for (let index = 0; index < text.length; index += 1) {
		if (text[index] === '|' && !isMarkdownEscaped(text, index)) {
			return true;
		}
	}
	return false;
}

function sameRange(left: MarkdownRange, right: MarkdownRange): boolean {
	return left.start === right.start && left.end === right.end;
}

function intersects(left: MarkdownRange, right: MarkdownRange): boolean {
	return left.start < right.end && right.start < left.end;
}

function contains(outer: MarkdownRange, inner: MarkdownRange): boolean {
	return outer.start <= inner.start && outer.end >= inner.end;
}

function inside(point: number | undefined, range: MarkdownRange): boolean {
	return point !== undefined && point >= range.start && point <= range.end;
}
