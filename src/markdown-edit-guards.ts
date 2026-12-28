import { createEmendCriticMarkupToken } from './critic-markup';
import {
	isMarkdownEscaped,
	markdownBacktickRunEnd,
	markdownLineNumberAt,
	scanMarkdown,
	scanMarkdownEditStructure,
} from './markdown-scanner';
import {
	findTableEditViolation,
	planTableEdits,
	type TableEditPlan,
} from './table-edit-policy';
import type { EditOperation } from './types';

interface SourceRange {
	start: number;
	end: number;
}

export interface GuardedMarkdownOperation extends SourceRange {
	operation: number;
	operationType: EditOperation['type'];
	insertionPoint?: number;
	text?: string;
	replacement?: string;
	comment?: string;
	compiledText?: string;
}

export interface MarkdownEditViolation {
	code: 'inline-code-range' | 'fenced-code-edit' | 'table-structure-edit';
	operation: number;
	operationType: EditOperation['type'];
	field: 'anchor' | 'target' | 'text' | 'replacement' | 'comment';
	line: number;
}

export function findMarkdownEditViolation(
	fullText: string,
	operations: readonly GuardedMarkdownOperation[],
	tablePlan?: TableEditPlan,
): MarkdownEditViolation | undefined {
	const scan = scanMarkdown(fullText);
	const { lines, semanticFences: fences, reviewFenceRanges } = scan;
	const { inlineCodeSpans: inlineSpans } = scanMarkdownEditStructure(scan);
	let firstViolation: MarkdownEditViolation | undefined;

	for (const operation of operations) {
		const field: MarkdownEditViolation['field'] = operation.operationType === 'insert' ? 'anchor' : 'target';
		const line = markdownLineNumberAt(
			lines,
			operation.operationType === 'insert'
				? operation.insertionPoint ?? operation.start
				: operation.start,
		);
		const violation = (
			code: MarkdownEditViolation['code'],
			violationField: MarkdownEditViolation['field'] = field,
		): MarkdownEditViolation => ({
			code,
			operation: operation.operation,
			operationType: operation.operationType,
			field: violationField,
			line,
		});
		const record = (candidate: MarkdownEditViolation): void => {
			if (!firstViolation || candidate.operation < firstViolation.operation) {
				firstViolation = candidate;
			}
		};

		if (operation.operationType === 'insert') {
			if (fences.some((fence) =>
				strictlyInside(operation.insertionPoint, fence) ||
				(!fence.closed && !fence.containerEnded && operation.insertionPoint === fence.end && operation.insertionPoint > fence.start)
			)) {
				record(violation('fenced-code-edit'));
			}
			const insertedText = operation.text ?? '';
			if (fences.some((fence) =>
				((operation.insertionPoint === fence.start || operation.insertionPoint === fence.openingStart) && !hasTrailingLineBreak(insertedText)) ||
				operation.insertionPoint === fence.closingContentEnd
			)) {
				record(violation('fenced-code-edit'));
			}
			const semanticOpening = fences.find((fence) =>
				operation.insertionPoint === fence.start || operation.insertionPoint === fence.openingStart
			);
			if (reviewFenceRanges.some((range) => {
				const sameOpening = semanticOpening !== undefined && range.openingStart === semanticOpening.start;
				return !sameOpening && (
					strictlyInside(operation.insertionPoint, range) ||
					(!range.closed && operation.insertionPoint === range.end && operation.insertionPoint > range.start)
				);
			})) {
				record(violation('fenced-code-edit'));
			}
		} else if (
			fences.some((fence) => intersects(operation, fence)) ||
			reviewFenceRanges.some((range) => intersects(operation, range))
		) {
			record(violation('fenced-code-edit'));
		}

		if (operation.operationType === 'insert') {
			if (inlineSpans.some((span) => strictlyInside(operation.insertionPoint, span))) {
				record(violation('inline-code-range'));
			}
			const insertedText = operation.text ?? '';
			if (inlineSpans.some((span) =>
				(operation.insertionPoint === span.start && insertedText.endsWith('`')) ||
				(operation.insertionPoint === span.end && insertedText.startsWith('`'))
			)) {
				record(violation('inline-code-range'));
			}
		} else if (inlineSpans.some((span) =>
			intersects(operation, span) && !contains(operation, span)
		)) {
			record(violation('inline-code-range'));
		}
	}

	const tableViolation = findTableEditViolation(tablePlan ?? planTableEdits(fullText, operations));
	if (tableViolation && (!firstViolation || tableViolation.operation < firstViolation.operation)) {
		return tableViolation;
	}
	return firstViolation;
}

export function findPayloadStructureViolation(
	fullText: string,
	operations: readonly GuardedMarkdownOperation[],
): MarkdownEditViolation | undefined {
	const sourceLines = scanMarkdown(fullText).lines;
	for (const operation of operations) {
		const wrapped = wrapOperationPayload(fullText, operation);
		if (!wrapped) {
			continue;
		}
		if (isPayloadStructureBalanced(wrapped)) {
			continue;
		}
		return {
			code: 'fenced-code-edit',
			operation: operation.operation,
			operationType: operation.operationType,
			field: wrapped.field,
			line: markdownLineNumberAt(
				sourceLines,
				operation.operationType === 'insert'
					? operation.insertionPoint ?? operation.start
					: operation.start,
			),
		};
	}
	return undefined;
}

interface WrappedOperationPayload {
	text: string;
	payloadStart: number;
	field: 'text' | 'replacement' | 'comment';
}

function wrapOperationPayload(
	fullText: string,
	operation: GuardedMarkdownOperation,
): WrappedOperationPayload | undefined {
	switch (operation.operationType) {
		case 'insert': {
			const payload = operation.text ?? '';
			const text = createEmendCriticMarkupToken('insertion', payload);
			return {
				text,
				payloadStart: text.length - payload.length - '++}'.length,
				field: 'text',
			};
		}
		case 'replace': {
			const payload = operation.replacement ?? '';
			const oldText = fullText.slice(operation.start, operation.end);
			const text = createEmendCriticMarkupToken('substitution', `${oldText}~>${payload}`);
			return {
				text,
				payloadStart: text.length - payload.length - '~~}'.length,
				field: 'replacement',
			};
		}
		case 'comment': {
			const payload = operation.comment ?? '';
			const text = createEmendCriticMarkupToken('comment', payload);
			return {
				text,
				payloadStart: text.length - payload.length - '<<}'.length,
				field: 'comment',
			};
		}
		case 'remove':
			return undefined;
	}
}

function isPayloadStructureBalanced(wrapped: WrappedOperationPayload): boolean {
	const scan = scanMarkdown(wrapped.text);
	if (scan.payloadFenceRanges.some((fence) => !fence.closed)) {
		return false;
	}
	return hasPairedBacktickRuns(wrapped.text, scan.payloadFenceRanges, wrapped.payloadStart);
}

function hasPairedBacktickRuns(
	payload: string,
	fences: readonly SourceRange[],
	payloadStart: number,
): boolean {
	const runs: Array<{ start: number; length: number }> = [];
	let index = 0;
	while (index < payload.length) {
		const fence = fences.find((range) => index >= range.start && index < range.end);
		if (fence) {
			index = fence.end;
			continue;
		}
		if (payload[index] !== '`' || isMarkdownEscaped(payload, index)) {
			index += 1;
			continue;
		}
		const end = markdownBacktickRunEnd(payload, index);
		if (index >= payloadStart) {
			runs.push({ start: index, length: end - index });
		}
		index = end;
	}

	const paired = new Set<number>();
	for (let runIndex = 0; runIndex < runs.length; runIndex += 1) {
		if (paired.has(runIndex)) {
			continue;
		}
		const run = runs[runIndex];
		if (!run) {
			continue;
		}
		const partner = runs.findIndex((candidate, candidateIndex) =>
			candidateIndex > runIndex &&
			!paired.has(candidateIndex) &&
			candidate.length === run.length
		);
		if (partner === -1) {
			return false;
		}
		for (let between = runIndex; between <= partner; between += 1) {
			paired.add(between);
		}
	}
	return true;
}

function hasTrailingLineBreak(text: string): boolean {
	return text.endsWith('\n') || text.endsWith('\r');
}

function intersects(left: SourceRange, right: SourceRange): boolean {
	return left.start < right.end && right.start < left.end;
}

function contains(outer: SourceRange, inner: SourceRange): boolean {
	return outer.start <= inner.start && outer.end >= inner.end;
}

function strictlyInside(point: number | undefined, range: SourceRange): boolean {
	return point !== undefined && point > range.start && point < range.end;
}
