import { readFileSync } from 'node:fs';
import { TFile } from 'obsidian';
import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest';
import type { AdditionalNoteSnapshot } from '../src/additional-notes-context';
import {
	requestAiResponse,
	type AiProviderRequest,
	type StreamEvent,
	type StreamResult,
} from '../src/provider-stream';
import { QUICK_ACTIONS } from '../src/quick-actions';
import {
	ContextCapacityError,
	accountRequestCharacters,
} from '../src/context-accounting';
import {
	buildUserPrompt,
	EditRequestCoordinator,
	ReadOnlyRequestCoordinator,
	type EditSubmission,
	type ReadOnlySubmission,
} from '../src/request-coordinator';
import type { RequestContext } from '../src/context';
import { operationEditStrategy } from '../src/operation-edit-strategy';
import type { ChatTarget } from '../src/selection-focus';
import type { NoteWriter } from '../src/note-writer';
import type {
	InstructionPromptParts,
	ProviderConfig,
	ProviderHistoryMessage,
} from '../src/types';
import type { WebSearchRunOptions, WebToolLoopResult } from '../src/web-search';

const provider: ProviderConfig = {
	name: 'Local test provider',
	baseUrl: 'http://127.0.0.1:8787/v1',
	apiKey: 'dummy-test-key',
	model: 'dummy-model',
	reasoningEffort: 'low',
	requestUsage: true,
	discoveredModels: [],
	contextWindowTokens: null,
	outputReserveTokens: null,
	contextCapacityInvalid: false,
};

const invalidCapacityProvider: ProviderConfig = {
	...provider,
	contextWindowTokens: 8000,
	outputReserveTokens: 8000,
	contextCapacityInvalid: true,
};

const validCapacityProvider: ProviderConfig = {
	...provider,
	contextWindowTokens: 128000,
	outputReserveTokens: 8000,
	contextCapacityInvalid: false,
};

const { operationsByFixtureId } = JSON.parse(readFileSync(
	new URL('./fixtures/table-operations.json', import.meta.url),
	'utf8',
)) as { operationsByFixtureId: Record<string, unknown[]> };
const tableFixtures = (JSON.parse(readFileSync(
	new URL('./fixtures/track-changes-compatibility.json', import.meta.url),
	'utf8',
)) as { fixtures: Array<{ id: string; original: string; emendAnnotated: string }> }).fixtures;

function tableFixture(id: string) {
	const fixture = tableFixtures.find((candidate) => candidate.id === id);
	if (!fixture) {
		throw new Error(`Missing table fixture ${id}.`);
	}
	return fixture;
}

function structuralCorrectionCandidate() {
	const firstTable = '| First | B |\n| --- | --- |\n| one | two |\n\n';
	const secondTable = '| SOURCE SENTINEL | B |\n| :--- | ---: |\n| keep | last |\n';
	const original = `${firstTable}${secondTable}`;
	const validRow = {
		type: 'replace',
		target: '| one | two |\n',
		replacement: '| REPLACEMENT SENTINEL | second |\n',
	};
	const malformedColumn = {
		type: 'replace',
		target: '| SOURCE SENTINEL | B |\n',
		replacement: '| SOURCE SENTINEL | B | C |\n',
	};
	const corrected = [
		{
			type: 'replace',
			target: '| SOURCE SENTINEL | B |',
			replacement: '| SOURCE SENTINEL | B | C |',
		},
		{ type: 'replace', target: '| :--- | ---: |', replacement: '| :--- | ---: | --- |' },
		{ type: 'replace', target: '| keep | last |\n', replacement: '| keep | last | three |\n' },
	];
	const correctedAnnotation = `${firstTable}{author="Emend"~~| SOURCE SENTINEL | B |~>| SOURCE SENTINEL | B | C |~~}\n{author="Emend"~~| :--- | ---: |~>| :--- | ---: | --- |~~}\n{author="Emend"~~| keep | last |\n~>| keep | last | three |\n~~}`;
	return {
		original,
		invalid: JSON.stringify([validRow, malformedColumn]),
		corrected: JSON.stringify(corrected),
		correctedAnnotation,
	};
}

function capacityProviderForTokens(tokens: number, slack = 1): ProviderConfig {
	const outputReserveTokens = 1000;
	const effectiveInputTokens = Math.max(1, tokens - slack);
	return {
		...provider,
		contextWindowTokens: effectiveInputTokens + outputReserveTokens,
		outputReserveTokens,
		contextCapacityInvalid: false,
	};
}

function requestTokens(request: AiProviderRequest): number {
	return accountRequestCharacters(request).estimatedInputTokens;
}

function requireRequest(
	request: AiProviderRequest | undefined,
): AiProviderRequest {
	if (!request) {
		throw new Error('Provider request missing.');
	}
	return request;
}

function sseResponse(content: string): Response {
	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			controller.enqueue(new TextEncoder().encode(
				`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n` +
					'data: [DONE]\n\n',
			));
			controller.close();
		},
	});
	return new Response(stream);
}

afterEach(() => {
	vi.unstubAllGlobals();
});

function makeContext(overrides: Partial<RequestContext> = {}): RequestContext {
	const file = new TFile();
	file.path = 'folder/note.md';
	return {
		file,
		sourceText: '# Note\nOriginal text',
		selection: { from: 0, to: 0 },
		noteLabel: 'folder/note.md',
		markdown: '# Note\nOriginal text',
		...overrides,
	};
}

function makeFocusedContext() {
	const selectedText = 'Focused first line.\nFocused second line with Unicode 🌱.';
	const sourceText = [
		'# Long note',
		'Before the focus. '.repeat(120),
		selectedText,
		'After the focus. '.repeat(120),
	].join('\n');
	const from = sourceText.indexOf(selectedText);
	const context = makeContext({
		sourceText,
		selection: { from, to: from + selectedText.length },
		markdown: 'Bounded window only.',
		notePath: 'Vault/folder/note.md',
	});
	return { context, selectedText };
}

function expectedFocusedPrompt(
	context: RequestContext,
	selectedText: string,
	prompt: string,
	additionalNotes = false,
) {
	const parts = [
		'Active note path:',
		'Vault/folder/note.md',
		'',
		'Active note Markdown:',
		'```markdown',
		`Full note (supporting context):\n${context.sourceText}\n\nSelected text (read-only conversational focus):\n${selectedText}`,
		'```',
	];
	if (additionalNotes) {
		parts.push(
			'',
			'## Additional note 1',
			'Additional notes are read-only context and are not edit targets.',
			'',
			'```markdown',
			'Additional only.',
			'```',
		);
	}
	parts.push('', 'User message:', prompt);
	return parts.join('\n');
}

function makeAdditionalNote(
	overrides: Partial<AdditionalNoteSnapshot> = {},
): AdditionalNoteSnapshot {
	return {
		sourcePath: 'Reference.md',
		markdown: 'Additional only.',
		sourceCharacters: 16,
		includedCharacters: 16,
		...overrides,
	};
}

function successfulRequest(
	events: StreamEvent[] = [
		{ type: 'content', text: 'Streamed answer' },
		{ type: 'reasoning', text: 'Folded reasoning' },
	],
) {
	return vi.fn(
		async (
			_request: AiProviderRequest,
			callbacks: { onEvent(event: StreamEvent): void },
			_signal: AbortSignal,
		): Promise<StreamResult> => {
			for (const event of events) {
				callbacks.onEvent(event);
			}
			return { content: 'Streamed answer', reasoning: 'Folded reasoning' };
		},
	);
}

function makeAdditionalNotesLoader() {
	return vi.fn(
		async (
			_paths: readonly string[],
			_activeNotePath: string,
			_signal: AbortSignal,
		): Promise<AdditionalNoteSnapshot[]> => [],
	);
}

function makeCoordinator(
	request = successfulRequest(),
	instructions: InstructionPromptParts = { skillTexts: new Map() },
	providerConfig: ProviderConfig = provider,
) {
	const loadInstructions = vi.fn(async () => instructions);
	const loadAdditionalNotes = makeAdditionalNotesLoader();
	const coordinator = new ReadOnlyRequestCoordinator({
		provider: providerConfig,
		loadAdditionalNotes,
		loadInstructions,
		request,
	});
	return { coordinator, loadAdditionalNotes, loadInstructions, request };
}

function makeSubmission(
	overrides: Partial<ReadOnlySubmission> = {},
): ReadOnlySubmission {
	return {
		context: makeContext(),
		mode: 'ask',
		chatTarget: 'note',
		prompt: 'What does this note say?',
		history: [],
		additionalNotePaths: [],
		callbacks: { onContent: vi.fn(), onReasoning: vi.fn() },
		signal: new AbortController().signal,
		...overrides,
	};
}

describe('ReadOnlyRequestCoordinator', () => {
	it('has no writer dependency and accepts only read-only submission modes', () => {
		type Dependencies = ConstructorParameters<
			typeof ReadOnlyRequestCoordinator
		>[0];
		type Mode = ReadOnlySubmission['mode'];
		type Target = ReadOnlySubmission['chatTarget'];

		expectTypeOf<Dependencies>().not.toHaveProperty('writer');
		expectTypeOf<Dependencies>().not.toHaveProperty('noteWriter');
		expectTypeOf<Dependencies['loadAdditionalNotes']>().toEqualTypeOf<
			Required<Dependencies>['loadAdditionalNotes']
		>();
		expectTypeOf<Mode>().toEqualTypeOf<'ask' | 'discuss' | 'brainstorm'>();
		expectTypeOf<Target>().toEqualTypeOf<ChatTarget>();
	});

	it.each(['ask', 'discuss', 'brainstorm'] as const)(
		'streams %s responses only through content and reasoning callbacks',
		async (mode) => {
			const { coordinator, request } = makeCoordinator();
			const submission = makeSubmission({ mode });
			const originalSource = submission.context.sourceText;

			const result = await coordinator.submit(submission);

			expect(result.content).toBe('Streamed answer');
			expect(result.failedExtractions).toBe(0);
			expect(result.skippedWebCalls).toBe(0);
			expect(result.failedSearches).toBe(0);
			expect(result.omittedEvidence).toBe(false);
			expect(submission.callbacks.onContent).toHaveBeenCalledExactlyOnceWith(
				'Streamed answer',
			);
			expect(submission.callbacks.onReasoning).toHaveBeenCalledExactlyOnceWith(
				'Folded reasoning',
			);
			expect(submission.context.sourceText).toBe(originalSource);
			const requestArg = request.mock.calls[0]?.[0];
			expect(requestArg?.systemPrompt).toContain('Respond only in chat.');
			expect(requestArg?.systemPrompt).not.toContain('CriticMarkup');
		},
	);

	it('rejects an invalid context capacity before loading instructions or additional notes', async () => {
		const { coordinator, loadAdditionalNotes, loadInstructions, request } =
			makeCoordinator(
				successfulRequest(),
				{ skillTexts: new Map() },
				invalidCapacityProvider,
			);

		const error = await coordinator
			.submit(makeSubmission())
			.catch((thrown: unknown) => thrown);

		expect(error).toBeInstanceOf(ContextCapacityError);
		expect(error).toMatchObject({ code: 'invalid-context-capacity' });
		expect(loadAdditionalNotes).not.toHaveBeenCalled();
		expect(loadInstructions).not.toHaveBeenCalled();
		expect(request).not.toHaveBeenCalled();
	});

	it('proceeds unchanged for a valid context capacity', async () => {
		const { coordinator, request } = makeCoordinator(
			successfulRequest(),
			{ skillTexts: new Map() },
			validCapacityProvider,
		);

		await expect(coordinator.submit(makeSubmission())).resolves.toMatchObject({
			content: 'Streamed answer',
		});
		expect(request).toHaveBeenCalledOnce();
	});

	it('loads current instructions for every request and places skills before AGENTS', async () => {
		const instructions: InstructionPromptParts = {
			agentText: 'Agent instructions',
			skillTexts: new Map([['skills/review/SKILL.md', 'Review skill']]),
		};
		const { coordinator, loadInstructions, request } = makeCoordinator(
			successfulRequest(),
			instructions,
		);

		await coordinator.submit(makeSubmission());
		await coordinator.submit(makeSubmission());

		expect(loadInstructions).toHaveBeenCalledTimes(2);
		for (const call of request.mock.calls) {
			const systemPrompt = call[0].systemPrompt;
			expect(systemPrompt.indexOf('Review skill')).toBeLessThan(
				systemPrompt.indexOf('Agent instructions'),
			);
		}
	});

	it('passes the full ready history through unchanged', async () => {
		const { coordinator, request } = makeCoordinator();
		const history: ProviderHistoryMessage[] = Array.from(
			{ length: 12 },
			(_, index) => ({
				role: index % 2 === 0 ? 'user' : 'assistant',
				content: `ready ${index}`,
				mode: 'ask',
				origin: index % 2 === 0 ? 'user' : 'model',
			}),
		);

		await coordinator.submit(makeSubmission({ history }));

		expect(request.mock.calls[0]?.[0].history).toEqual(history);
	});

	it('adds an estimated usage source using the exact request and response text', async () => {
		const { coordinator, request } = makeCoordinator();

		const result = await coordinator.submit(makeSubmission());

		const requestArg = request.mock.calls[0]?.[0];
		if (!requestArg) {
			throw new Error('Provider request missing.');
		}
		const promptTokens = Math.max(
			1,
			Math.ceil(
				(requestArg.systemPrompt.length +
					requestArg.userPrompt.length +
					requestArg.history.reduce((sum, item) => sum + item.content.length, 0)) /
					4,
			),
		);
		const completionTokens = Math.max(
			1,
			Math.ceil((result.content.length + result.reasoning.length) / 4),
		);
		expect(result.usage).toEqual({
			promptTokens,
			completionTokens,
			totalTokens: promptTokens + completionTokens,
			source: 'estimated',
		});
	});

	it('labels valid provider usage and preserves zero counts', async () => {
		const request = vi.fn(async (): Promise<StreamResult> => ({
			content: 'Streamed answer',
			reasoning: 'Folded reasoning',
			usage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
		}));
		const { coordinator } = makeCoordinator(request);

		const result = await coordinator.submit(makeSubmission());

		expect(result.usage).toEqual({
			promptTokens: 0,
			completionTokens: 0,
			totalTokens: 0,
			source: 'provider',
		});
	});

	it('builds prompts from captured context without an opt-in path', async () => {
		const { coordinator, request } = makeCoordinator();

		await coordinator.submit(makeSubmission());

		const userPrompt = request.mock.calls[0]?.[0].userPrompt ?? '';
		expect(userPrompt).toContain('# Note\nOriginal text');
		expect(userPrompt).toContain('What does this note say?');
		expect(userPrompt).not.toContain('folder/note.md');
	});

	it('includes only the explicitly captured opt-in note path', async () => {
		const { coordinator, request } = makeCoordinator();
		const context = makeContext({ notePath: 'Vault/folder/note.md' });

		await coordinator.submit(makeSubmission({ context }));

		const userPrompt = request.mock.calls[0]?.[0].userPrompt ?? '';
		expect(userPrompt).toContain('Vault/folder/note.md');
	});

	it('uses complete focused sections for Chat Selection and byte-for-byte bounded ordinary Chat', async () => {
		const { context, selectedText } = makeFocusedContext();
		const { coordinator, loadAdditionalNotes, request } = makeCoordinator();
		loadAdditionalNotes.mockResolvedValue([makeAdditionalNote()]);
		const history: ProviderHistoryMessage[] = [
			{ role: 'user', content: 'Earlier question', mode: 'ask', origin: 'user' },
			{ role: 'assistant', content: 'Earlier answer', mode: 'ask', origin: 'model' },
		];
		const prompt = 'Discuss only the focus.';
		const expectedFocused = expectedFocusedPrompt(
			context,
			selectedText,
			prompt,
			true,
		);

		await coordinator.submit(makeSubmission({
			context,
			mode: 'ask',
			chatTarget: 'selection',
			prompt,
			history,
			additionalNotePaths: ['Reference.md'],
		}));

		const focusedRequest = requireRequest(request.mock.calls[0]?.[0]);
		expect(focusedRequest.userPrompt).toBe(expectedFocused);
		expect(focusedRequest.systemPrompt).toContain('Respond only in chat.');
		expect(focusedRequest.history).toEqual(history);
		expect(loadAdditionalNotes).toHaveBeenCalledExactlyOnceWith(
			['Reference.md'],
			'folder/note.md',
			expect.any(AbortSignal),
		);

		await coordinator.submit(makeSubmission({
			context,
			chatTarget: 'note',
			prompt,
			history,
			additionalNotePaths: ['Reference.md'],
		}));

		const ordinaryRequest = requireRequest(request.mock.calls[1]?.[0]);
		const expectedOrdinary = [
			'Active note path:',
			'Vault/folder/note.md',
			'',
			'Active note Markdown:',
			'```markdown',
			'Bounded window only.',
			'```',
			'',
			'## Additional note 1',
			'Additional notes are read-only context and are not edit targets.',
			'',
			'```markdown',
			'Additional only.',
			'```',
			'',
			'User message:',
			prompt,
		].join('\n');
		expect(buildUserPrompt(context, prompt, [makeAdditionalNote()])).toBe(
			expectedOrdinary,
		);
		expect(ordinaryRequest.userPrompt).toBe(expectedOrdinary);
		expect(ordinaryRequest.userPrompt).not.toContain(context.sourceText);
	});

	it('passes the caller AbortSignal to the provider', async () => {
		const { coordinator, request } = makeCoordinator();
		const controller = new AbortController();

		await coordinator.submit(makeSubmission({ signal: controller.signal }));

		expect(request.mock.calls[0]?.[2]).toBe(controller.signal);
	});

	it.each(['provider error', 'abort'])(
		'does not mutate note text after a %s',
		async (failure) => {
			const error =
				failure === 'abort'
					? new DOMException('Stopped', 'AbortError')
					: new Error('Provider unavailable');
			const request = vi.fn(async () => {
				throw error;
			});
			const { coordinator } = makeCoordinator(request);
			const submission = makeSubmission();
			const originalSource = submission.context.sourceText;

			await expect(coordinator.submit(submission)).rejects.toBe(error);

			expect(submission.context.sourceText).toBe(originalSource);
			expect(submission.callbacks.onContent).not.toHaveBeenCalled();
			expect(submission.callbacks.onReasoning).not.toHaveBeenCalled();
		},
	);
	it.each(['ask', 'discuss', 'brainstorm'] as const)(
		'loads exact additional-note paths before instructions and labels them for %s',
		async (mode) => {
			const order: string[] = [];
			const request = vi.fn(async (
				_request: AiProviderRequest,
			): Promise<StreamResult> => {
				order.push('request');
				return { content: 'Answer', reasoning: '' };
			});
			const { coordinator, loadAdditionalNotes, loadInstructions } =
				makeCoordinator(request);
			loadAdditionalNotes.mockImplementation(async () => {
				order.push('additional notes');
				return [
					makeAdditionalNote({ providerPath: 'Vault/Reference.md' }),
					makeAdditionalNote({
						sourcePath: 'Second.md',
						markdown: 'Second additional note.',
					}),
				];
			});
			loadInstructions.mockImplementation(async () => {
				order.push('instructions');
				return { skillTexts: new Map() };
			});
			const additionalNotePaths = ['Reference.md', 'Second.md'];
			const submission = makeSubmission({ mode, additionalNotePaths });

			await coordinator.submit(submission);

			expect(loadAdditionalNotes).toHaveBeenCalledExactlyOnceWith(
				additionalNotePaths,
				'folder/note.md',
				submission.signal,
			);
			expect(order).toEqual(['additional notes', 'instructions', 'request']);
			const userPrompt = request.mock.calls[0]?.[0].userPrompt ?? '';
			const activeContextIndex = userPrompt.indexOf('Active note Markdown:');
			const firstAdditionalIndex = userPrompt.indexOf('## Additional note 1');
			const secondAdditionalIndex = userPrompt.indexOf('## Additional note 2');
			const userMessageIndex = userPrompt.indexOf('User message:');
			expect(activeContextIndex).toBeGreaterThanOrEqual(0);
			expect(firstAdditionalIndex).toBeGreaterThan(activeContextIndex);
			expect(secondAdditionalIndex).toBeGreaterThan(firstAdditionalIndex);
			expect(userMessageIndex).toBeGreaterThan(secondAdditionalIndex);
			expect(userPrompt).toContain('Path: Vault/Reference.md');
			expect(userPrompt).toContain('Additional only.');
			expect(userPrompt).toContain('Second additional note.');
			expect(userPrompt).not.toContain('Path: Second.md');
		},
	);

	it('omits the additional-note section for an empty path selection', async () => {
		const { coordinator, loadAdditionalNotes, request } = makeCoordinator();
		const submission = makeSubmission({ additionalNotePaths: [] });

		await coordinator.submit(submission);

		expect(loadAdditionalNotes).toHaveBeenCalledExactlyOnceWith(
			[],
			'folder/note.md',
			submission.signal,
		);
		expect(request.mock.calls[0]?.[0].userPrompt).not.toContain(
			'## Additional note',
		);
	});

	it('estimates usage from the exact prompt augmented with additional notes', async () => {
		const { coordinator, loadAdditionalNotes, request } = makeCoordinator();
		loadAdditionalNotes.mockResolvedValue([makeAdditionalNote()]);

		const result = await coordinator.submit(
			makeSubmission({ additionalNotePaths: ['Reference.md'] }),
		);

		const expectedUserPrompt = [
			'Active note Markdown:',
			'```markdown',
			'# Note\nOriginal text',
			'```',
			'',
			'## Additional note 1',
			'Additional notes are read-only context and are not edit targets.',
			'',
			'```markdown',
			'Additional only.',
			'```',
			'',
			'User message:',
			'What does this note say?',
		].join('\n');
		const requestArg = request.mock.calls[0]?.[0];
		if (!requestArg) {
			throw new Error('Provider request missing.');
		}
		expect(requestArg.userPrompt).toBe(expectedUserPrompt);
		const promptTokens = Math.max(
			1,
			Math.ceil((requestArg.systemPrompt.length + expectedUserPrompt.length) / 4),
		);
		const completionTokens = Math.max(
			1,
			Math.ceil((result.content.length + result.reasoning.length) / 4),
		);
		expect(result.usage).toEqual({
			promptTokens,
			completionTokens,
			totalTokens: promptTokens + completionTokens,
			source: 'estimated',
		});
	});
});

function editRequest(
	response: string,
	reasoning = 'Editing the complete note.',
) {
	return vi.fn(
		async (
			_request: AiProviderRequest,
			callbacks: { onEvent(event: StreamEvent): void },
			_signal: AbortSignal,
		): Promise<StreamResult> => {
			if (reasoning) {
				callbacks.onEvent({ type: 'reasoning', text: reasoning });
			}
			for (const chunk of response.match(/.{1,5}/gs) ?? []) {
				callbacks.onEvent({ type: 'content', text: chunk });
			}
			return { content: response, reasoning };
		},
	);
}

function makeEditCoordinator<T extends typeof requestAiResponse>(
	request: T,
	currentText = '# Note\nOriginal text',
	providerConfig: ProviderConfig = provider,
) {
	const writer: NoteWriter = {
		readCurrentText: vi.fn(async () => currentText),
		write: vi.fn(async () => undefined),
		isTargetCurrent: vi.fn(() => true),
	};
	const loadInstructions = vi.fn(async () => ({ skillTexts: new Map() }));
	const loadAdditionalNotes = makeAdditionalNotesLoader();
	const coordinator = new EditRequestCoordinator({
		provider: providerConfig,
		loadAdditionalNotes,
		loadInstructions,
		request,
		writer,
		editStrategy: operationEditStrategy,
	});
	return { coordinator, loadAdditionalNotes, loadInstructions, request, writer };
}

function makeEditSubmission(
	overrides: Partial<EditSubmission> = {},
): EditSubmission {
	return {
		context: makeContext(),
		mode: 'edit',
		prompt: 'Improve this note.',
		history: [],
		additionalNotePaths: [],
		callbacks: { onReasoning: vi.fn() },
		signal: new AbortController().signal,
		...overrides,
	};
}

describe('EditRequestCoordinator', () => {
	it('accepts only Edit and owns the writer dependency', () => {
		type Mode = EditSubmission['mode'];
		type Dependencies = ConstructorParameters<
			typeof EditRequestCoordinator
		>[0];

		expectTypeOf<Mode>().toEqualTypeOf<'edit'>();
		expectTypeOf<Dependencies>().toHaveProperty('writer');
	});

	it('rejects an invalid context capacity before reading, loading, or writing', async () => {
		const {
			coordinator,
			loadAdditionalNotes,
			loadInstructions,
			request,
			writer,
		} = makeEditCoordinator(
			editRequest('[]'),
			'# Note\nOriginal text',
			invalidCapacityProvider,
		);

		const error = await coordinator
			.submit(makeEditSubmission())
			.catch((thrown: unknown) => thrown);

		expect(error).toBeInstanceOf(ContextCapacityError);
		expect(error).toMatchObject({ code: 'invalid-context-capacity' });
		expect(loadAdditionalNotes).not.toHaveBeenCalled();
		expect(loadInstructions).not.toHaveBeenCalled();
		expect(request).not.toHaveBeenCalled();
		expect(writer.readCurrentText).not.toHaveBeenCalled();
		expect(writer.write).not.toHaveBeenCalled();
	});

	it('proceeds unchanged for a valid context capacity', async () => {
		const { coordinator, request } = makeEditCoordinator(
			editRequest('[]'),
			'# Note\nOriginal text',
			validCapacityProvider,
		);

		await expect(
			coordinator.submit(makeEditSubmission()),
		).resolves.toMatchObject({ applied: false, changeCount: 0 });
		expect(request).toHaveBeenCalledOnce();
	});

	it('always sends the complete captured source instead of bounded context', async () => {
		const sourceText = 'START\n' + 'long note content\n'.repeat(100) + 'END';
		const context = makeContext({
			sourceText,
			markdown: '[...]\nbounded window\n[...]',
		});
		const { coordinator, request } = makeEditCoordinator(
			editRequest('[]'),
			sourceText,
		);

		await coordinator.submit(makeEditSubmission({ context }));

		const userPrompt = request.mock.calls[0]?.[0].userPrompt ?? '';
		expect(userPrompt).toContain(sourceText);
		expect(userPrompt).not.toContain('bounded window');
		expect(userPrompt).not.toContain('[...]');
		expect(request.mock.calls[0]?.[0].systemPrompt).toContain(
			'bare JSON array',
		);
	});

	it('passes the full ready history through unchanged', async () => {
		const { coordinator, request } = makeEditCoordinator(editRequest('[]'));
		const history: ProviderHistoryMessage[] = Array.from(
			{ length: 12 },
			(_, index) => ({
				role: index % 2 === 0 ? 'user' : 'assistant',
				content: `ready ${index}`,
				mode: 'edit',
				origin: index % 2 === 0 ? 'user' : 'local-edit-status',
			}),
		);

		await coordinator.submit(makeEditSubmission({ history }));

		expect(request.mock.calls[0]?.[0].history).toEqual(history);
	});

	it.each(QUICK_ACTIONS)(
		'$id uses the same additional-note loading and prompt path',
		async (action) => {
			const order: string[] = [];
			const request = editRequest('[]');
			const { coordinator, loadAdditionalNotes, loadInstructions } =
				makeEditCoordinator(request);
			loadAdditionalNotes.mockImplementation(async () => {
				order.push('additional notes');
				return [makeAdditionalNote()];
			});
			loadInstructions.mockImplementation(async () => {
				order.push('instructions');
				return { skillTexts: new Map() };
			});
			const originalRequest = request.getMockImplementation();
			request.mockImplementation(async (...args) => {
				order.push('request');
				return originalRequest?.(...args) ?? { content: '[]', reasoning: '' };
			});
			const additionalNotePaths = ['Reference.md'];
			const submission = makeEditSubmission({
				prompt: action.prompt,
				additionalNotePaths,
			});

			await coordinator.submit(submission);

			expect(loadAdditionalNotes).toHaveBeenCalledExactlyOnceWith(
				additionalNotePaths,
				'folder/note.md',
				submission.signal,
			);
			expect(order).toEqual(['additional notes', 'instructions', 'request']);
			const userPrompt = request.mock.calls[0]?.[0].userPrompt ?? '';
			expect(userPrompt.indexOf('Active note Markdown:')).toBeLessThan(
				userPrompt.indexOf('## Additional note 1'),
			);
			expect(userPrompt.indexOf('## Additional note 1')).toBeLessThan(
				userPrompt.indexOf('User message:'),
			);
			expect(userPrompt).toContain('Additional only.');
			expect(userPrompt).toContain(`User message:\n${action.prompt}`);
		},
	);

	it('streams reasoning while buffering the edit privately and writes after completion', async () => {
		const response = JSON.stringify([
			{ type: 'replace', target: 'Original', replacement: 'Edited' },
		]);
		const request = editRequest(response);
		const { coordinator, writer } = makeEditCoordinator(request);
		const submission = makeEditSubmission();

		const result = await coordinator.submit(submission);

		expect(result).toMatchObject({
			applied: true,
			changeCount: 1,
			usage: { source: 'estimated' },
		});
		expect(submission.callbacks.onReasoning).toHaveBeenCalledExactlyOnceWith(
			'Editing the complete note.',
		);
		expect(writer.write).toHaveBeenCalledExactlyOnceWith(
			submission.context.file,
			'# Note\n{author="Emend"~~Original~>Edited~~} text',
		);
		expect(request.mock.invocationCallOrder[0]).toBeLessThan(
			(writer.write as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0] ??
				0,
		);
	});

	it('returns the envelope summary with the applied result and never writes it', async () => {
		const sourceText = '# Note\nOriginal text';
		const response = JSON.stringify({
			summary: 'Replaced the opening.',
			operations: [{ type: 'replace', target: 'Original', replacement: 'Edited' }],
		});
		const { coordinator, writer } = makeEditCoordinator(
			editRequest(response),
			sourceText,
		);
		const submission = makeEditSubmission();

		const result = await coordinator.submit(submission);

		expect(result).toMatchObject({
			applied: true,
			changeCount: 1,
			summary: 'Replaced the opening.',
		});
		expect(writer.write).toHaveBeenCalledExactlyOnceWith(
			submission.context.file,
			'# Note\n{author="Emend"~~Original~>Edited~~} text',
		);
		expect(
			(writer.write as ReturnType<typeof vi.fn>).mock.calls[0]?.[1],
		).not.toContain('Replaced the opening.');
	});

	it('returns the envelope summary for a no-op without writing', async () => {
		const response = JSON.stringify({
			summary: 'Reviewed the note without changing it.',
			operations: [],
		});
		const { coordinator, writer } = makeEditCoordinator(
			editRequest(response),
			'# Note\nOriginal text',
		);

		const result = await coordinator.submit(makeEditSubmission());

		expect(result).toMatchObject({
			applied: false,
			changeCount: 0,
			summary: 'Reviewed the note without changing it.',
		});
		expect(writer.write).not.toHaveBeenCalled();
	});

	it('keeps only the successful candidate summary after a correction', async () => {
		const sourceText = '# Note\nOriginal text';
		const invalidResponse = JSON.stringify({
			summary: 'Rejected summary.',
			operations: [{ type: 'remove', target: 'missing' }],
		});
		const validResponse = JSON.stringify({
			summary: 'Replaced Original with Edited.',
			operations: [{ type: 'replace', target: 'Original', replacement: 'Edited' }],
		});
		const request = editRequest('');
		request
			.mockResolvedValueOnce({ content: invalidResponse, reasoning: '' })
			.mockResolvedValueOnce({ content: validResponse, reasoning: '' });
		const { coordinator, writer } = makeEditCoordinator(request, sourceText);
		const onRetry = vi.fn();
		const submission = makeEditSubmission({
			callbacks: { onReasoning: vi.fn(), onRetry },
		});

		const result = await coordinator.submit(submission);

		expect(request).toHaveBeenCalledTimes(2);
		expect(onRetry).toHaveBeenCalledOnce();
		expect(result.summary).toBe('Replaced Original with Edited.');
		expect(result.summary).not.toContain('Rejected');
		expect(writer.write).toHaveBeenCalledExactlyOnceWith(
			submission.context.file,
			'# Note\n{author="Emend"~~Original~>Edited~~} text',
		);
	});

	it('rejects a later malformed structural Operation without writing', async () => {
		const candidate = structuralCorrectionCandidate();
		const request = editRequest(candidate.invalid);
		const { coordinator, writer } = makeEditCoordinator(request, candidate.original);
		const context = makeContext({ sourceText: candidate.original, markdown: candidate.original });
		const onRetry = vi.fn();

		const error = await coordinator.submit(makeEditSubmission({
			context,
			callbacks: { onReasoning: vi.fn(), onRetry },
		})).catch((thrown: unknown) => thrown);

		expect(error).toMatchObject({
			code: 'table-structure-edit',
			operation: 2,
			field: 'replacement',
		});
		expect((error as Error).message).toContain('Operation 2');
		expect((error as Error).message).not.toContain('SOURCE SENTINEL');
		expect((error as Error).message).not.toContain('REPLACEMENT SENTINEL');
		expect(request).toHaveBeenCalledTimes(2);
		expect(onRetry).toHaveBeenCalledOnce();
		const feedback = request.mock.calls[1]?.[0].continuation?.[1]?.content ?? '';
		expect(feedback).toContain('"operation":2');
		expect(feedback).not.toContain('SOURCE SENTINEL');
		expect(feedback).not.toContain('REPLACEMENT SENTINEL');
		expect(writer.readCurrentText).not.toHaveBeenCalled();
		expect(writer.write).not.toHaveBeenCalled();
		expect(context.sourceText).toBe(candidate.original);
	});

	it('applies one corrected structural candidate atomically', async () => {
		const candidate = structuralCorrectionCandidate();
		const request = editRequest(candidate.invalid)
			.mockResolvedValueOnce({ content: candidate.invalid, reasoning: '' })
			.mockResolvedValueOnce({ content: candidate.corrected, reasoning: '' });
		const { coordinator, writer } = makeEditCoordinator(request, candidate.original);
		const context = makeContext({ sourceText: candidate.original, markdown: candidate.original });

		await expect(coordinator.submit(makeEditSubmission({ context }))).resolves.toMatchObject({
			applied: true,
			changeCount: 3,
		});
		expect(request).toHaveBeenCalledTimes(2);
		expect(writer.write).toHaveBeenCalledExactlyOnceWith(
			context.file,
			candidate.correctedAnnotation,
		);
		expect(candidate.correctedAnnotation).not.toContain('REPLACEMENT SENTINEL | second');
	});

	it('applies a comment-only operation with zero text changes and its summary item', async () => {
		const sourceText = '# Note\nOriginal text';
		const request = editRequest(JSON.stringify([
			{ type: 'comment', target: 'Original', comment: 'Review this.' },
		]));
		const { coordinator, writer } = makeEditCoordinator(request, sourceText);
		const submission = makeEditSubmission();

		const result = await coordinator.submit(submission);

		const originalStart = sourceText.indexOf('Original');
		expect(result).toMatchObject({ applied: true, changeCount: 0 });
		expect(result.summaryItems).toEqual([{
			type: 'comment',
			start: originalStart,
			end: originalStart + 'Original'.length,
		}]);
		expect(writer.write).toHaveBeenCalledExactlyOnceWith(
			submission.context.file,
			'# Note\nOriginal{author="Emend">>Review this.<<} text',
		);
	});

	it('rejects an Operation target found only in an additional note without writing', async () => {
		const additionalNote = makeAdditionalNote();
		const originalAdditionalMarkdown = additionalNote.markdown;
		const request = editRequest(JSON.stringify([
			{ type: 'replace', target: 'Additional only', replacement: 'Changed' },
		]));
		const { coordinator, loadAdditionalNotes, writer } =
			makeEditCoordinator(request);
		loadAdditionalNotes.mockResolvedValue([additionalNote]);
		const submission = makeEditSubmission({
			additionalNotePaths: ['Reference.md'],
		});

		await expect(coordinator.submit(submission)).rejects.toThrow(/not found|match/i);

		expect(request).toHaveBeenCalledTimes(2);
		expect(writer.readCurrentText).not.toHaveBeenCalled();
		expect(writer.write).not.toHaveBeenCalled();
		expect(submission.context.sourceText).toBe('# Note\nOriginal text');
		expect(additionalNote.markdown).toBe(originalAdditionalMarkdown);
	});

	it('applies an active-note insertion without changing additional-note text', async () => {
		const additionalNote = makeAdditionalNote();
		const request = editRequest(JSON.stringify([
			{ type: 'insert', anchor: 'Original', position: 'after', text: ' changed' },
		]));
		const { coordinator, loadAdditionalNotes, writer } =
			makeEditCoordinator(request);
		loadAdditionalNotes.mockResolvedValue([additionalNote]);
		const submission = makeEditSubmission({
			additionalNotePaths: ['Reference.md'],
		});

		await expect(coordinator.submit(submission)).resolves.toMatchObject({
			applied: true,
			changeCount: 1,
		});

		expect(writer.write).toHaveBeenCalledExactlyOnceWith(
			submission.context.file,
			'# Note\nOriginal{author="Emend"++ changed++} text',
		);
		expect(additionalNote.markdown).toBe('Additional only.');
	});

	it('returns an unchanged result and performs no write for a no-op', async () => {
		const sourceText = '# Note\nOriginal text';
		const { coordinator, writer } = makeEditCoordinator(
			editRequest('[]'),
			sourceText,
		);

		const result = await coordinator.submit(makeEditSubmission());

		expect(result).toMatchObject({
			applied: false,
			changeCount: 0,
			usage: { source: 'estimated' },
		});
		expect(writer.write).not.toHaveBeenCalled();
	});

	it.each([
		{ label: 'empty Operations', response: '[]' },
		{
			label: 'identical complete-row replacement',
			response: JSON.stringify([{
				type: 'replace',
				target: '| one | two |\n',
				replacement: '| one | two |\n',
			}]),
		},
	])('keeps structural no-ops free of freshness reads and writes: $label', async ({ response }) => {
		const fixture = tableFixture('table-row-replace');
		const request = editRequest(response);
		const { coordinator, writer } = makeEditCoordinator(request, fixture.original);
		const context = makeContext({ sourceText: fixture.original, markdown: fixture.original });

		await expect(coordinator.submit(makeEditSubmission({ context }))).resolves.toMatchObject({
			applied: false,
			changeCount: 0,
		});
		expect(request).toHaveBeenCalledOnce();
		expect(writer.readCurrentText).not.toHaveBeenCalled();
		expect(writer.write).not.toHaveBeenCalled();
	});

	it('writes identical structural bytes through Full-note and full-range Selection', async () => {
		const fixture = tableFixture('table-column-add-per-row');
		const response = JSON.stringify(operationsByFixtureId[fixture.id]);
		const request = editRequest(response);
		const { coordinator, writer } = makeEditCoordinator(request, fixture.original);
		const context = makeContext({ sourceText: fixture.original, markdown: fixture.original });

		await expect(coordinator.submit(makeEditSubmission({ context }))).resolves.toMatchObject({
			applied: true,
			changeCount: 3,
		});
		expect(writer.write).toHaveBeenCalledExactlyOnceWith(context.file, fixture.emendAnnotated);
	});

	it('rejects invalid output without writing', async () => {
		const { coordinator, writer } = makeEditCoordinator(
			editRequest('Here is my answer instead of the note.'),
		);

		await expect(coordinator.submit(makeEditSubmission())).rejects.toThrow();

		expect(writer.readCurrentText).not.toHaveBeenCalled();
		expect(writer.write).not.toHaveBeenCalled();
	});

	it.each(['provider error', 'abort'])(
		'does not write after a %s',
		async (failure) => {
			const error =
				failure === 'abort'
					? new DOMException('Stopped', 'AbortError')
					: new Error('Provider unavailable');
			const request = vi.fn(async () => {
				throw error;
			});
			const { coordinator, writer } = makeEditCoordinator(request);

			await expect(coordinator.submit(makeEditSubmission())).rejects.toBe(error);

			expect(writer.readCurrentText).not.toHaveBeenCalled();
			expect(writer.write).not.toHaveBeenCalled();
		},
	);

	it('does not write when the note changed before stream completion', async () => {
		const { coordinator, writer } = makeEditCoordinator(
			editRequest(JSON.stringify([
				{ type: 'insert', anchor: 'Original', position: 'after', text: ' added' },
			])),
			'# Note\nEdited while waiting',
		);

		await expect(coordinator.submit(makeEditSubmission())).rejects.toThrow(
			'The note changed while Emend was responding. No edits were applied.',
		);

		expect(writer.write).not.toHaveBeenCalled();
	});

	it('does not write when aborted while the post-stream read is pending', async () => {
		const { coordinator, writer } = makeEditCoordinator(
			editRequest(JSON.stringify([
				{ type: 'replace', target: 'Original', replacement: 'Edited' },
			])),
		);
		const controller = new AbortController();
		let finishRead!: (text: string) => void;
		let markReadStarted!: () => void;
		const readStarted = new Promise<void>((resolve) => {
			markReadStarted = resolve;
		});
		writer.readCurrentText = vi.fn(() => {
			markReadStarted();
			return new Promise<string>((resolve) => {
				finishRead = resolve;
			});
		});

		const submission = makeEditSubmission({ signal: controller.signal });
		const pending = coordinator.submit(submission);
		await readStarted;
		controller.abort();
		finishRead(submission.context.sourceText);

		await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
		expect(writer.write).not.toHaveBeenCalled();
	});

	it('corrects one invalid response and writes minimal markup once with identical captured context', async () => {
		const sourceText = '# Note\nThey have a plan.';
		const validResponse = JSON.stringify([
			{
				type: 'replace',
				target: 'They have a plan.',
				replacement: 'They has a plan.',
			},
		]);
		const request = editRequest('not-json')
			.mockImplementationOnce(async (_request, callbacks) => {
				callbacks.onEvent({ type: 'reasoning', text: 'First thought.' });
				return {
					content: 'not-json',
					reasoning: 'First thought.',
					usage: { promptTokens: 10, completionTokens: 2, totalTokens: 12 },
				};
			})
			.mockImplementationOnce(async (_request, callbacks) => {
				callbacks.onEvent({ type: 'reasoning', text: 'Second thought.' });
				return {
					content: validResponse,
					reasoning: 'Second thought.',
					usage: { promptTokens: 20, completionTokens: 5, totalTokens: 25 },
				};
			});
		const { coordinator, loadAdditionalNotes, loadInstructions, writer } =
			makeEditCoordinator(request, sourceText);
		loadAdditionalNotes.mockResolvedValue([makeAdditionalNote()]);
		const history: ProviderHistoryMessage[] = [
			{ role: 'user', content: 'Earlier question', mode: 'edit', origin: 'user' },
			{ role: 'assistant', content: 'Earlier summary', mode: 'edit', origin: 'local-edit-status' },
		];
		const onRetry = vi.fn();
		const submission = makeEditSubmission({
			context: makeContext({ sourceText, markdown: '[...]\nbounded\n[...]' }),
			history,
			additionalNotePaths: ['Reference.md'],
			callbacks: { onReasoning: vi.fn(), onRetry },
		});

		const result = await coordinator.submit(submission);

		expect(request).toHaveBeenCalledTimes(2);
		expect(loadAdditionalNotes).toHaveBeenCalledOnce();
		expect(loadInstructions).toHaveBeenCalledOnce();
		expect(writer.readCurrentText).toHaveBeenCalledOnce();
		expect(writer.write).toHaveBeenCalledExactlyOnceWith(
			submission.context.file,
			'# Note\nThey {author="Emend"~~have~>has~~} a plan.',
		);
		expect(result).toEqual({
			applied: true,
			changeCount: 1,
			summaryItems: [{
				type: 'replace',
				start: sourceText.indexOf('They have a plan.'),
				end: sourceText.indexOf('They have a plan.') + 'They have a plan.'.length,
			}],
			usage: {
				promptTokens: 30,
				completionTokens: 7,
				totalTokens: 37,
				source: 'provider',
			},
		});
		expect(submission.callbacks.onReasoning).toHaveBeenCalledTimes(2);
		expect(onRetry).toHaveBeenCalledOnce();
		expect(onRetry.mock.invocationCallOrder[0]).toBeGreaterThan(
			request.mock.invocationCallOrder[0] ?? -1,
		);
		expect(onRetry.mock.invocationCallOrder[0]).toBeLessThan(
			request.mock.invocationCallOrder[1] ?? 0,
		);
		const firstRequest = request.mock.calls[0]?.[0];
		const secondRequest = request.mock.calls[1]?.[0];
		if (!firstRequest || !secondRequest) {
			throw new Error('Correction request missing.');
		}
		expect(firstRequest.userPrompt).toContain(sourceText);
		expect(firstRequest.userPrompt).not.toContain('bounded');
		expect(firstRequest.userPrompt).toContain('Additional only.');
		expect(firstRequest.history).toEqual(history);
		const { continuation, ...correctionBaseRequest } = secondRequest;
		expect(correctionBaseRequest).toEqual(firstRequest);
		expect(continuation?.[0]).toEqual({ role: 'assistant', content: 'not-json' });
		expect(continuation?.[1]?.role).toBe('user');
		expect(continuation?.[1]?.content).toContain('Return only a new complete JSON array of operations, or an envelope object with operations and an optional summary, against the unchanged original snapshot.');
		expect(continuation?.[1]?.content).toContain('"code":"invalid-json"');
	});

	it('rejects an added table column after exactly two invalid responses without reading or writing', async () => {
		const sourceText = '| Alpha | Beta |\n| --- | --- |\n| one | two |';
		const invalidResponse = JSON.stringify([
			{ type: 'replace', target: '| Alpha | Beta |', replacement: '| Alpha | New | Beta |' },
		]);
		const request = editRequest(invalidResponse);
		const { coordinator, writer } = makeEditCoordinator(request, sourceText);
		const context = makeContext({ sourceText, markdown: sourceText });

		await expect(coordinator.submit(makeEditSubmission({ context }))).rejects.toMatchObject({
			code: 'table-structure-edit',
			operation: 1,
			field: 'replacement',
			line: 1,
		});

		expect(request).toHaveBeenCalledTimes(2);
		expect(writer.readCurrentText).not.toHaveBeenCalled();
		expect(writer.write).not.toHaveBeenCalled();
	});

	it.each([
		{
			label: 'complete header replacement',
			original: '| A | B |\n| --- | --- |\n| one | two |\n',
			operations: [{ type: 'replace', target: '| A | B |\n', replacement: '| Alpha | Beta |\n' }],
			annotated: '{author="Emend"~~| A | B |\n~>| Alpha | Beta |\n~~}| --- | --- |\n| one | two |\n',
			malformed: [{ type: 'replace', target: '| A | B |', replacement: '| Alpha | Beta |' }],
		},
		{
			label: 'after-delimiter insertion',
			original: '| A | B |\n| --- | --- |\n| one | two |\n',
			operations: [{ type: 'insert', anchor: '| --- | --- |\n', position: 'after', text: '| first | body |\n' }],
			annotated: '| A | B |\n| --- | --- |\n{author="Emend"++| first | body |\n++}| one | two |\n',
			malformed: [{ type: 'insert', anchor: '| --- | --- |\n', position: 'after', text: '| first | body |' }],
		},
		{
			label: 'blockquote row replacement',
			original: '> | A | B |\n> | --- | --- |\n> | one | two |\n',
			operations: [{ type: 'replace', target: '> | one | two |\n', replacement: '> | first | second |\n' }],
			annotated: '> | A | B |\n> | --- | --- |\n{author="Emend"~~> | one | two |\n~>> | first | second |\n~~}',
			malformed: [{ type: 'replace', target: '> | one | two |\n', replacement: '| first | second |\n' }],
		},
		{
			label: 'no-outer-pipe row replacement',
			original: 'A | B\n--- | ---\none | two\n',
			operations: [{ type: 'replace', target: 'one | two\n', replacement: 'first | second\n' }],
			annotated: 'A | B\n--- | ---\n{author="Emend"~~one | two\n~>first | second\n~~}',
			malformed: [{ type: 'replace', target: 'one | two\n', replacement: '| first | second |\n' }],
		},
	])('writes $label atomically and rejects its malformed counterpart', async ({
		original,
		operations,
		annotated,
		malformed,
	}) => {
		const validRequest = editRequest(JSON.stringify(operations));
		const valid = makeEditCoordinator(validRequest, original);
		const context = makeContext({ sourceText: original, markdown: original });
		await expect(valid.coordinator.submit(makeEditSubmission({ context }))).resolves.toMatchObject({
			applied: true,
			changeCount: 1,
		});
		expect(validRequest).toHaveBeenCalledOnce();
		expect(valid.writer.write).toHaveBeenCalledExactlyOnceWith(context.file, annotated);

		const invalidResponse = JSON.stringify(malformed);
		const invalidRequest = editRequest(invalidResponse);
		const invalid = makeEditCoordinator(invalidRequest, original);
		await expect(invalid.coordinator.submit(makeEditSubmission({ context })))
			.rejects.toMatchObject({ code: 'table-structure-edit' });
		expect(invalidRequest).toHaveBeenCalledTimes(2);
		expect(invalid.writer.readCurrentText).not.toHaveBeenCalled();
		expect(invalid.writer.write).not.toHaveBeenCalled();
		expect(context.sourceText).toBe(original);
	});

	it('rejects invalid structure across a cross-boundary pending token without reading or writing', async () => {
		const sourceText = '| A | B |\n| --- | --- |\n| one | two |\n| {++pending | two |\n\n++} after';
		const response = JSON.stringify([{
			type: 'replace',
			target: '| one | two |\n',
			replacement: '| first | second | extra |\n',
		}]);
		const request = editRequest(response);
		const { coordinator, writer } = makeEditCoordinator(request, sourceText);
		const context = makeContext({ sourceText, markdown: sourceText });
		const onRetry = vi.fn();

		await expect(coordinator.submit(makeEditSubmission({
			context,
			callbacks: { onReasoning: vi.fn(), onRetry },
		}))).rejects.toMatchObject({ code: 'table-structure-edit', operation: 1 });
		expect(request).toHaveBeenCalledTimes(2);
		expect(onRetry).toHaveBeenCalledOnce();
		expect(writer.readCurrentText).not.toHaveBeenCalled();
		expect(writer.write).not.toHaveBeenCalled();
		expect(context.sourceText).toBe(sourceText);
	});

	it.each([
		{
			label: 'ordinal table membership changes',
			sourceText: '{~~A | B~>A B~~}\n| --- | --- |\n| a | b |\n\n| H | I |\n| ---- | ---- |\n| one | two |\n\n| C | D |\n{~~nope~>| --- | --- |~~}\n| c | d |',
			operations: [
				{ type: 'replace', target: '| H | I |', replacement: '| H | I | J |' },
				{ type: 'replace', target: '| ---- | ---- |', replacement: '| ---- | ---- | ---- |' },
				{ type: 'replace', target: '| one | two |\n', replacement: '| one | two | three | four |\n' },
			],
		},
		{
			label: 'outside projection violation before nested Operation',
			sourceText: '| A | B |\n| --- | --- |\n| {~~one~>uno~~} | two |\n| keep | last |\n| pending | {~~two~>two |\n\n~~} after',
			operations: [
				{ type: 'replace', target: '| keep | last |\n', replacement: '| kept | final |\n' },
				{ type: 'replace', target: 'one', replacement: 'bad | pipe' },
			],
		},
	])('rejects $label before the Full-note writer', async ({ sourceText, operations }) => {
		const response = JSON.stringify(operations);
		const request = editRequest(response);
		const { coordinator, writer } = makeEditCoordinator(request, sourceText);
		const context = makeContext({ sourceText, markdown: sourceText });
		const onRetry = vi.fn();

		await expect(coordinator.submit(makeEditSubmission({
			context,
			callbacks: { onReasoning: vi.fn(), onRetry },
		}))).rejects.toMatchObject({
			code: 'table-structure-edit',
			operation: 1,
			field: 'replacement',
		});
		expect(request).toHaveBeenCalledTimes(2);
		expect(onRetry).toHaveBeenCalledOnce();
		expect(writer.readCurrentText).not.toHaveBeenCalled();
		expect(writer.write).not.toHaveBeenCalled();
		expect(context.sourceText).toBe(sourceText);
	});

	it('rejects source-table replacement across a crossing region before the Full-note writer', async () => {
		const sourceText = '{~~A | B~>A B~~}\n--- | ---\none | two\nC | D\n{++--- | ---++}\nc | d {++\n\n++}';
		const response = JSON.stringify([{
			type: 'replace',
			target: 'one | two\n',
			replacement: 'first | second\n',
		}]);
		const request = editRequest(response);
		const { coordinator, writer } = makeEditCoordinator(request, sourceText);
		const context = makeContext({ sourceText, markdown: sourceText });
		const onRetry = vi.fn();

		await expect(coordinator.submit(makeEditSubmission({
			context,
			callbacks: { onReasoning: vi.fn(), onRetry },
		}))).rejects.toMatchObject({
			code: 'table-structure-edit',
			operation: 1,
			field: 'replacement',
		});
		expect(request).toHaveBeenCalledTimes(2);
		expect(onRetry).toHaveBeenCalledOnce();
		expect(writer.readCurrentText).not.toHaveBeenCalled();
		expect(writer.write).not.toHaveBeenCalled();
		expect(context.sourceText).toBe(sourceText);
	});

	it('rejects an invalid accepted row after pending per-row cards before the Full-note writer', async () => {
		const sourceText = `${tableFixture('table-column-add-per-row').emendAnnotated}\nAfter`;
		const response = JSON.stringify([{
			type: 'insert',
			anchor: '\nAfter',
			position: 'before',
			text: '| keep | last |\n',
		}]);
		const request = editRequest(response);
		const { coordinator, writer } = makeEditCoordinator(request, sourceText);
		const context = makeContext({ sourceText, markdown: sourceText });
		const onRetry = vi.fn();

		await expect(coordinator.submit(makeEditSubmission({
			context,
			callbacks: { onReasoning: vi.fn(), onRetry },
		}))).rejects.toMatchObject({
			code: 'table-structure-edit',
			operation: 1,
			field: 'text',
		});
		expect(request).toHaveBeenCalledTimes(2);
		expect(onRetry).toHaveBeenCalledOnce();
		expect(writer.readCurrentText).not.toHaveBeenCalled();
		expect(writer.write).not.toHaveBeenCalled();
		expect(context.sourceText).toBe(sourceText);
	});

	it('writes a valid append at a zero-length rejected insertion boundary', async () => {
		const sourceText = `${tableFixture('table-column-add-per-row').emendAnnotated}{author="Emend"++| added | row | three |\n++}\nAfter`;
		const response = JSON.stringify([{
			type: 'insert',
			anchor: '\nAfter',
			position: 'before',
			text: '| keep | last | added |\n',
		}]);
		const annotated = sourceText.replace('\nAfter', '{author="Emend"++| keep | last | added |\n++}\nAfter');
		const request = editRequest(response);
		const { coordinator, writer } = makeEditCoordinator(request, sourceText);
		const context = makeContext({ sourceText, markdown: sourceText });

		await expect(coordinator.submit(makeEditSubmission({ context }))).resolves.toMatchObject({
			applied: true,
			changeCount: 1,
		});
		expect(request).toHaveBeenCalledOnce();
		expect(writer.write).toHaveBeenCalledExactlyOnceWith(context.file, annotated);
		expect(context.sourceText).toBe(sourceText);
	});

	it('rejects an invalid-width append at a zero-length rejected insertion boundary', async () => {
		const sourceText = `${tableFixture('table-column-add-per-row').emendAnnotated}{author="Emend"++| added | row | three |\n++}\nAfter`;
		const response = JSON.stringify([{
			type: 'insert',
			anchor: '\nAfter',
			position: 'before',
			text: '| keep | last |\n',
		}]);
		const request = editRequest(response);
		const { coordinator, writer } = makeEditCoordinator(request, sourceText);
		const context = makeContext({ sourceText, markdown: sourceText });
		const onRetry = vi.fn();

		await expect(coordinator.submit(makeEditSubmission({
			context,
			callbacks: { onReasoning: vi.fn(), onRetry },
		}))).rejects.toMatchObject({ code: 'table-structure-edit', operation: 1, field: 'text' });
		expect(request).toHaveBeenCalledTimes(2);
		expect(onRetry).toHaveBeenCalledOnce();
		expect(writer.readCurrentText).not.toHaveBeenCalled();
		expect(writer.write).not.toHaveBeenCalled();
		expect(context.sourceText).toBe(sourceText);
	});

	it('writes independent row replacement before pending heading content', async () => {
		const sourceText = '{author="Emend"~~| A | B |~>| Alpha | Beta |~~}\n{author="Emend"~~| --- | --- |~>| :--- | ---: |~~}\n| one | two |\n{author="Emend"++# Heading\n++}\nAfter';
		const response = JSON.stringify([{
			type: 'replace',
			target: '| one | two |\n',
			replacement: '| first | second |\n',
		}]);
		const annotated = sourceText.replace('| one | two |\n', '{author="Emend"~~| one | two |\n~>| first | second |\n~~}');
		const request = editRequest(response);
		const { coordinator, writer } = makeEditCoordinator(request, sourceText);
		const context = makeContext({ sourceText, markdown: sourceText });

		await expect(coordinator.submit(makeEditSubmission({ context }))).resolves.toMatchObject({
			applied: true,
			changeCount: 1,
		});
		expect(request).toHaveBeenCalledOnce();
		expect(writer.write).toHaveBeenCalledExactlyOnceWith(context.file, annotated);
		expect(context.sourceText).toBe(sourceText);
	});

	it('writes independent row replacement across heading then row insertions', async () => {
		const sourceText = '{author="Emend"~~| A | B |~>| Alpha | Beta |~~}\n{author="Emend"~~| --- | --- |~>| :--- | ---: |~~}\n| one | two |\n{author="Emend"++# Heading\n++}{author="Emend"++| outside | row |\n++}\nAfter';
		const response = JSON.stringify([{
			type: 'replace',
			target: '| one | two |\n',
			replacement: '| first | second |\n',
		}]);
		const annotated = sourceText.replace('| one | two |\n', '{author="Emend"~~| one | two |\n~>| first | second |\n~~}');
		const request = editRequest(response);
		const { coordinator, writer } = makeEditCoordinator(request, sourceText);
		const context = makeContext({ sourceText, markdown: sourceText });

		await expect(coordinator.submit(makeEditSubmission({ context }))).resolves.toMatchObject({
			applied: true,
			changeCount: 1,
		});
		expect(request).toHaveBeenCalledOnce();
		expect(writer.write).toHaveBeenCalledExactlyOnceWith(context.file, annotated);
		expect(context.sourceText).toBe(sourceText);
	});

	it.each([
		[
			'minimized delimiter fragmentation',
			'| Left | Right |\n| --- | --- |\n| \\| two | three |',
			[{ type: 'replace', target: '\\|', replacement: `${'\\'.repeat(3)}|` }],
		],
		[
			'composed backslash parity',
			'| Left | Right |\n| --- | --- |\n| \\ab\\| two | three |',
			[{ type: 'remove', target: 'a' }, { type: 'remove', target: 'b' }],
		],
		[
			'insertion offset parity',
			'Alpha | Beta\n--- | ---\none\\\\|two',
			[{ type: 'insert', anchor: '\\', position: 'before', text: 'x', occurrence: 2 }],
		],
	])('rejects composed table edits with two calls and zero writes: %s', async (_label, sourceText, operations) => {
		const request = editRequest(JSON.stringify(operations));
		const { coordinator, writer } = makeEditCoordinator(request, sourceText);
		const context = makeContext({ sourceText, markdown: sourceText });

		await expect(coordinator.submit(makeEditSubmission({ context }))).rejects.toMatchObject({
			code: 'table-structure-edit',
			line: 3,
		});
		expect(request).toHaveBeenCalledTimes(2);
		expect(writer.readCurrentText).not.toHaveBeenCalled();
		expect(writer.write).not.toHaveBeenCalled();
	});

	it('rejects fenced-code edits without reading or writing the full note', async () => {
		const sourceText = 'Before\n```\nalpha\n```\nAfter';
		const request = editRequest(JSON.stringify([{ type: 'remove', target: 'alpha' }]));
		const { coordinator, writer } = makeEditCoordinator(request, sourceText);
		const context = makeContext({ sourceText, markdown: sourceText });

		await expect(coordinator.submit(makeEditSubmission({ context }))).rejects.toMatchObject({
			code: 'fenced-code-edit',
			line: 3,
		});
		expect(request).toHaveBeenCalledTimes(2);
		expect(writer.readCurrentText).not.toHaveBeenCalled();
		expect(writer.write).not.toHaveBeenCalled();
	});

	it('rejects list-created review-parser shadow edits with two calls and zero writes', async () => {
		const sourceText = '- ```\n  alpha\n  ```\nAfter';
		const request = editRequest(JSON.stringify([
			{ type: 'replace', target: 'After', replacement: 'Following' },
		]));
		const { coordinator, writer } = makeEditCoordinator(request, sourceText);
		const context = makeContext({ sourceText, markdown: sourceText });

		await expect(coordinator.submit(makeEditSubmission({ context }))).rejects.toMatchObject({
			code: 'fenced-code-edit',
			line: 4,
		});
		expect(request).toHaveBeenCalledTimes(2);
		expect(writer.readCurrentText).not.toHaveBeenCalled();
		expect(writer.write).not.toHaveBeenCalled();
	});

	it('rejects leading-newline insertion before a closing line ending with two calls and zero writes', async () => {
		const sourceText = '```\nalpha\n```\nAfter';
		const request = editRequest(JSON.stringify([
			{ type: 'insert', anchor: '```', position: 'after', text: '\nadded', occurrence: 2 },
		]));
		const { coordinator, writer } = makeEditCoordinator(request, sourceText);
		const context = makeContext({ sourceText, markdown: sourceText });

		await expect(coordinator.submit(makeEditSubmission({ context }))).rejects.toMatchObject({
			code: 'fenced-code-edit',
			line: 3,
		});
		expect(request).toHaveBeenCalledTimes(2);
		expect(writer.readCurrentText).not.toHaveBeenCalled();
		expect(writer.write).not.toHaveBeenCalled();
	});

	it('rejects nested semantic openings inside another review shadow with two calls and zero writes', async () => {
		const sourceText = '```alpha```\n~~~\ninside\n~~~\n```\nAfter';
		const request = editRequest(JSON.stringify([
			{ type: 'insert', anchor: '~~~', position: 'before', text: 'added\n', occurrence: 1 },
		]));
		const { coordinator, writer } = makeEditCoordinator(request, sourceText);
		const context = makeContext({ sourceText, markdown: sourceText });

		await expect(coordinator.submit(makeEditSubmission({ context }))).rejects.toMatchObject({
			code: 'fenced-code-edit',
			line: 2,
		});
		expect(request).toHaveBeenCalledTimes(2);
		expect(writer.readCurrentText).not.toHaveBeenCalled();
		expect(writer.write).not.toHaveBeenCalled();
	});

	it('corrects an unsafe inline-code target to a complete span with bounded feedback', async () => {
		const sourceText = 'Before `alpha` after';
		const invalidResponse = JSON.stringify([
			{ type: 'replace', target: 'alpha', replacement: 'PRIVATE REPLACEMENT' },
		]);
		const validResponse = JSON.stringify([
			{ type: 'replace', target: '`alpha`', replacement: '`beta`' },
		]);
		const request = editRequest(invalidResponse)
			.mockResolvedValueOnce({ content: invalidResponse, reasoning: '' })
			.mockResolvedValueOnce({ content: validResponse, reasoning: '' });
		const { coordinator, writer } = makeEditCoordinator(request, sourceText);
		const submission = makeEditSubmission({
			context: makeContext({ sourceText, markdown: sourceText }),
		});

		await expect(coordinator.submit(submission)).resolves.toMatchObject({ applied: true });
		expect(request).toHaveBeenCalledTimes(2);
		const feedback = request.mock.calls[1]?.[0].continuation?.[1]?.content ?? '';
		expect(feedback).toContain('"code":"inline-code-range"');
		expect(feedback).toContain('"line":1');
		expect(feedback).not.toContain('PRIVATE REPLACEMENT');
		expect(writer.write).toHaveBeenCalledExactlyOnceWith(
			submission.context.file,
			'Before {author="Emend"~~`alpha`~>`beta`~~} after',
		);
	});

	it('accepts a corrected single-cell replacement after rejecting an added column', async () => {
		const sourceText = '| Alpha | Beta |\n| --- | --- |\n| one | two |';
		const invalidResponse = JSON.stringify([
			{ type: 'replace', target: '| Alpha | Beta |', replacement: '| Alpha | New | Beta |' },
		]);
		const validResponse = JSON.stringify([
			{ type: 'replace', target: 'Alpha', replacement: 'First' },
		]);
		const request = editRequest(invalidResponse)
			.mockResolvedValueOnce({ content: invalidResponse, reasoning: '' })
			.mockResolvedValueOnce({ content: validResponse, reasoning: '' });
		const { coordinator, writer } = makeEditCoordinator(request, sourceText);
		const submission = makeEditSubmission({
			context: makeContext({ sourceText, markdown: sourceText }),
		});

		await expect(coordinator.submit(submission)).resolves.toMatchObject({
			applied: true,
			changeCount: 1,
		});
		expect(request).toHaveBeenCalledTimes(2);
		expect(request.mock.calls[1]?.[0].continuation?.[1]?.content).toContain('"code":"table-structure-edit"');
		expect(writer.write).toHaveBeenCalledExactlyOnceWith(
			submission.context.file,
			'| {author="Emend"~~Alpha~>First~~} | Beta |\n| --- | --- |\n| one | two |',
		);
	});

	it.each(['mixed', 'missing'] as const)(
		'estimates both rounds independently when provider usage is %s',
		async (usageCase) => {
			const request = editRequest('bad')
				.mockResolvedValueOnce({
					content: 'bad',
					reasoning: '',
					...(usageCase === 'mixed'
						? { usage: { promptTokens: 10, completionTokens: 2, totalTokens: 12 } }
						: {}),
				})
				.mockResolvedValueOnce({ content: '[]', reasoning: '' });
			const { coordinator } = makeEditCoordinator(request);

			const result = await coordinator.submit(makeEditSubmission());

			expect(request).toHaveBeenCalledTimes(2);
			const responses = ['bad', '[]'];
			const roundUsages = request.mock.calls.map((call, index) => {
				const roundRequest = call[0];
				const promptCharacters = roundRequest.systemPrompt.length +
					roundRequest.userPrompt.length +
					(roundRequest.continuation ?? []).reduce(
						(sum, message) => sum + message.content.length,
						0,
					);
				const promptTokens = Math.max(1, Math.ceil(promptCharacters / 4));
				const completionTokens = Math.max(
					1,
					Math.ceil((responses[index] ?? '').length / 4),
				);
				return { promptTokens, completionTokens };
			});
			const promptTokens = roundUsages.reduce(
				(sum, usage) => sum + usage.promptTokens,
				0,
			);
			const completionTokens = roundUsages.reduce(
				(sum, usage) => sum + usage.completionTokens,
				0,
			);
			expect(result.usage).toEqual({
				promptTokens,
				completionTokens,
				totalTokens: promptTokens + completionTokens,
				source: 'estimated',
			});
		},
	);

	it.each(['provider error', 'abort'])(
		'does not read or write after a second-round %s',
		async (failure) => {
			const controller = new AbortController();
			const error = failure === 'abort'
				? new DOMException('Stopped', 'AbortError')
				: new Error('Provider unavailable');
			const request = editRequest('not-json')
				.mockResolvedValueOnce({ content: 'not-json', reasoning: '' })
				.mockImplementationOnce(async () => {
					if (failure === 'abort') {
						controller.abort();
					}
					throw error;
				});
			const { coordinator, writer } = makeEditCoordinator(request);

			await expect(coordinator.submit(makeEditSubmission({
				signal: controller.signal,
			}))).rejects.toBe(error);

			expect(request).toHaveBeenCalledTimes(2);
			expect(writer.readCurrentText).not.toHaveBeenCalled();
			expect(writer.write).not.toHaveBeenCalled();
		},
	);

	it('retains the exact stale-source error after a successful correction', async () => {
		const request = editRequest('not-json')
			.mockResolvedValueOnce({ content: 'not-json', reasoning: '' })
			.mockResolvedValueOnce({
				content: JSON.stringify([
					{ type: 'replace', target: 'Original', replacement: 'Edited' },
				]),
				reasoning: '',
			});
		const { coordinator, writer } = makeEditCoordinator(
			request,
			'# Note\nEdited while waiting',
		);

		await expect(coordinator.submit(makeEditSubmission())).rejects.toThrow(
			'The note changed while Emend was responding. No edits were applied.',
		);

		expect(request).toHaveBeenCalledTimes(2);
		expect(writer.write).not.toHaveBeenCalled();
	});
});


describe('stale and aborted structural candidates', () => {
	const fixture = tableFixture('table-row-replace');
	const response = JSON.stringify(operationsByFixtureId[fixture.id]);

	it('keeps a Full-note disk/editor mismatch terminal without a third request or write', async () => {
		const request = editRequest(response);
		const { coordinator, writer } = makeEditCoordinator(
			request,
			`${fixture.original}| changed | elsewhere |\n`,
		);
		const context = makeContext({ sourceText: fixture.original, markdown: fixture.original });
		const onRetry = vi.fn();

		await expect(coordinator.submit(makeEditSubmission({
			context,
			callbacks: { onReasoning: vi.fn(), onRetry },
		}))).rejects.toThrow('The note changed while Emend was responding. No edits were applied.');
		expect(request).toHaveBeenCalledOnce();
		expect(onRetry).not.toHaveBeenCalled();
		expect(writer.write).not.toHaveBeenCalled();
	});

	it.each(['after stream', 'during freshness'] as const)(
		'keeps an abort %s terminal without correction or a write',
		async (timing) => {
			const controller = new AbortController();
			const request = timing === 'after stream'
				? vi.fn(async (): Promise<StreamResult> => {
					controller.abort();
					return { content: response, reasoning: '' };
				})
				: editRequest(response);
			const { coordinator, writer } = makeEditCoordinator(request, fixture.original);
			const context = makeContext({ sourceText: fixture.original, markdown: fixture.original });
			const onRetry = vi.fn();
			if (timing === 'during freshness') {
				let finishRead!: (text: string) => void;
				writer.readCurrentText = vi.fn(() => new Promise<string>((resolve) => {
					finishRead = resolve;
				}));
				const pending = coordinator.submit(makeEditSubmission({
					context,
					signal: controller.signal,
					callbacks: { onReasoning: vi.fn(), onRetry },
				}));
				const rejection = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
				await vi.waitFor(() => expect(writer.readCurrentText).toHaveBeenCalledOnce());
				controller.abort();
				finishRead(fixture.original);
				await rejection;
			} else {
				await expect(coordinator.submit(makeEditSubmission({
					context,
					signal: controller.signal,
					callbacks: { onReasoning: vi.fn(), onRetry },
				}))).rejects.toMatchObject({ name: 'AbortError' });
			}
			expect(request).toHaveBeenCalledOnce();
			expect(onRetry).not.toHaveBeenCalled();
			expect(writer.write).not.toHaveBeenCalled();
		},
	);
});


describe('ReadOnlyRequestCoordinator web routing', () => {
	it.each(['review', 'auto'] as const)('routes %s submissions with the isolated question, cap, failures, and all rounds', async (mode) => {
		const ordinaryRequest = successfulRequest();
		const webSubmit = vi.fn(async (
			request: AiProviderRequest,
			options: WebSearchRunOptions,
		): Promise<WebToolLoopResult> => {
			options.callbacks.onEvent({ type: 'content', text: 'Web answer' });
			return {
				content: 'Web answer',
				reasoning: 'Main reasoning',
				sources: [{ id: 'S1', title: 'Source', url: 'https://example.test/source' }],
				activities: [],
				failedExtractions: 2,
				maxToolCalls: 7,
				skippedWebCalls: 3,
				failedSearches: 4,
				omittedEvidence: true,
				rounds: [
					{
						request,
						result: {
							content: '',
							reasoning: 'Main reasoning',
							usage: { promptTokens: 10, completionTokens: 2, totalTokens: 12 },
						},
					},
					{
						request: {
							provider,
							systemPrompt: 'Reader system',
							userPrompt: 'Reader question',
							history: [],
						},
						result: {
							content: '{}',
							reasoning: 'Private reader reasoning',
							usage: { promptTokens: 20, completionTokens: 5, totalTokens: 25 },
						},
					},
				],
			};
		});
		const coordinator = new ReadOnlyRequestCoordinator({
			provider,
			loadAdditionalNotes: makeAdditionalNotesLoader(),
			loadInstructions: async () => ({ skillTexts: new Map() }),
			request: ordinaryRequest,
			webSearch: { submit: webSubmit },
		});
		const reviewCalls = vi.fn(async (
			calls: Parameters<WebSearchRunOptions['reviewCalls']>[0],
		) => calls);
		const onActivity = vi.fn();
		const submission = makeSubmission({
			prompt: 'Only this typed question',
			webSearch: {
				mode,
				maxToolCalls: 7,
				maxContentCharactersPerCall: 12345,
				reviewCalls,
				onActivity,
			},
		});

		const result = await coordinator.submit(submission);

		expect(ordinaryRequest).not.toHaveBeenCalled();
		expect(webSubmit).toHaveBeenCalledOnce();
		const [webRequest, webOptions] = webSubmit.mock.calls[0] ?? [];
		expect(webRequest?.userPrompt).toContain('Active note Markdown:');
		expect(webRequest?.userPrompt).toContain('User message:\nOnly this typed question');
		expect(webOptions).toMatchObject({
			mode,
			maxToolCalls: 7,
			maxContentCharactersPerCall: 12345,
			question: 'Only this typed question',
			reviewCalls,
			onActivity,
		});
		expect(webOptions?.question).not.toBe(webRequest?.userPrompt);
		expect(webOptions?.question).not.toContain('Active note Markdown:');
		expect(result.content).toBe('Web answer');
		expect(result.reasoning).toBe('Main reasoning');
		expect(result.failedExtractions).toBe(2);
		expect(result.maxToolCalls).toBe(7);
		expect(result.skippedWebCalls).toBe(3);
		expect(result.failedSearches).toBe(4);
		expect(result.omittedEvidence).toBe(true);
		expect(result.sources).toEqual([{ id: 'S1', title: 'Source', url: 'https://example.test/source' }]);
		expect(result.usage).toEqual({ promptTokens: 30, completionTokens: 7, totalTokens: 37, source: 'provider' });
	});

	it.each(['review', 'auto'] as const)(
		'forwards the draft reset callback into %s web submissions',
		async (mode) => {
			const ordinaryRequest = successfulRequest();
			const webSubmit = vi.fn(async (
				request: AiProviderRequest,
				options: WebSearchRunOptions,
			): Promise<WebToolLoopResult> => {
				options.callbacks.onContentReset?.();
				return {
					content: 'Web answer',
					reasoning: '',
					sources: [],
					activities: [],
					failedExtractions: 0,
					failedSearches: 0,
					maxToolCalls: 7,
					skippedWebCalls: 0,
					omittedEvidence: false,
					rounds: [{
						request,
						result: {
							content: 'Web answer',
							reasoning: '',
							usage: { promptTokens: 10, completionTokens: 2, totalTokens: 12 },
						},
					}],
				};
			});
			const coordinator = new ReadOnlyRequestCoordinator({
				provider,
				loadAdditionalNotes: makeAdditionalNotesLoader(),
				loadInstructions: async () => ({ skillTexts: new Map() }),
				request: ordinaryRequest,
				webSearch: { submit: webSubmit },
			});
			const submission = makeSubmission({
				callbacks: {
					onContent: vi.fn(),
					onReasoning: vi.fn(),
					onContentReset: vi.fn(),
				},
				webSearch: {
					mode,
					maxToolCalls: 8,
					maxContentCharactersPerCall: 20000,
					reviewCalls: async (calls) => calls,
					onActivity: vi.fn(),
				},
			});

			const result = await coordinator.submit(submission);

			const [, webOptions] = webSubmit.mock.calls[0] ?? [];
			expect(webOptions?.callbacks.onContentReset).toBe(
				submission.callbacks.onContentReset,
			);
			expect(submission.callbacks.onContentReset).toHaveBeenCalledOnce();
			expect(submission.callbacks.onContent).not.toHaveBeenCalled();
			expect(submission.callbacks.onReasoning).not.toHaveBeenCalled();
			expect(ordinaryRequest).not.toHaveBeenCalled();
			expect(result.content).toBe('Web answer');
		},
	);

	it('never invokes the draft reset callback for Web Off submissions', async () => {
		const { coordinator, request } = makeCoordinator();
		const onContent = vi.fn();
		const onReasoning = vi.fn();
		const onContentReset = vi.fn();
		const submission = makeSubmission({
			callbacks: { onContent, onReasoning, onContentReset },
		});

		const result = await coordinator.submit(submission);

		expect(onContentReset).not.toHaveBeenCalled();
		expect(onContent).toHaveBeenCalledExactlyOnceWith('Streamed answer');
		expect(onReasoning).toHaveBeenCalledExactlyOnceWith('Folded reasoning');
		expect(request).toHaveBeenCalledOnce();
		expect(result.content).toBe('Streamed answer');
	});

	it.each(['review', 'auto'] as const)(
		'routes %s Chat Selection with the focused main request and isolated typed question',
		async (mode) => {
			const ordinaryRequest = successfulRequest();
			const webSubmit = vi.fn(async (
				request: AiProviderRequest,
				_options: WebSearchRunOptions,
			): Promise<WebToolLoopResult> => ({
				content: 'Focused web answer',
				reasoning: '',
				sources: [],
				activities: [],
				failedExtractions: 0,
				failedSearches: 0,
				maxToolCalls: 7,
				skippedWebCalls: 0,
				omittedEvidence: false,
				rounds: [{
					request,
					result: {
						content: 'Focused web answer',
						reasoning: '',
						usage: { promptTokens: 10, completionTokens: 2, totalTokens: 12 },
					},
				}],
			}));
			const loadAdditionalNotes = makeAdditionalNotesLoader();
			loadAdditionalNotes.mockResolvedValue([makeAdditionalNote()]);
			const coordinator = new ReadOnlyRequestCoordinator({
				provider,
				loadAdditionalNotes,
				loadInstructions: async () => ({ skillTexts: new Map() }),
				request: ordinaryRequest,
				webSearch: { submit: webSubmit },
			});
			const { context, selectedText } = makeFocusedContext();
			const history: ProviderHistoryMessage[] = [
				{ role: 'user', content: 'Recent question', mode: 'ask', origin: 'user' },
			];
			const reviewCalls = vi.fn(async (
				calls: Parameters<WebSearchRunOptions['reviewCalls']>[0],
			) => calls);
			const onActivity = vi.fn();

			await coordinator.submit(makeSubmission({
				context,
				mode: 'ask',
				chatTarget: 'selection',
				prompt: 'Only this focused question',
				history,
				additionalNotePaths: ['Reference.md'],
				webSearch: {
					mode,
					maxToolCalls: 7,
					maxContentCharactersPerCall: 12345,
					reviewCalls,
					onActivity,
				},
			}));

			expect(ordinaryRequest).not.toHaveBeenCalled();
			expect(webSubmit).toHaveBeenCalledOnce();
			const [webRequest, webOptions] = webSubmit.mock.calls[0] ?? [];
			expect(webRequest?.userPrompt).toBe(expectedFocusedPrompt(
				context,
				selectedText,
				'Only this focused question',
				true,
			));
			expect(webRequest?.systemPrompt).toContain('Respond only in chat.');
			expect(webRequest?.history).toEqual(history);
			expect(webOptions).toMatchObject({
				mode,
				question: 'Only this focused question',
				reviewCalls,
				onActivity,
			});
			expect(webOptions?.question).not.toContain('Full note (supporting context):');
		},
	);

	it('estimates every main and reader round independently when reader usage is missing', async () => {
		const webSubmit = vi.fn(async (
			request: AiProviderRequest,
			_options: WebSearchRunOptions,
		): Promise<WebToolLoopResult> => ({
			content: 'Web answer',
			reasoning: '',
			sources: [],
			activities: [],
			failedExtractions: 0,
			failedSearches: 0,
			maxToolCalls: 7,
			skippedWebCalls: 0,
			omittedEvidence: false,
			rounds: [
				{
					request,
					result: {
						content: 'Web answer',
						reasoning: '',
						usage: { promptTokens: 100, completionTokens: 100, totalTokens: 200 },
					},
				},
				{
					request: {
						provider,
						systemPrompt: '1234',
						userPrompt: '12345678',
						history: [],
					},
					result: { content: '1234', reasoning: '12' },
				},
			],
		}));
		const coordinator = new ReadOnlyRequestCoordinator({
			provider,
			loadAdditionalNotes: makeAdditionalNotesLoader(),
			loadInstructions: async () => ({ skillTexts: new Map() }),
			request: successfulRequest(),
			webSearch: { submit: webSubmit },
		});

		const result = await coordinator.submit(makeSubmission({
			webSearch: {
				mode: 'auto',
				maxToolCalls: 8,
				maxContentCharactersPerCall: 20000,
				reviewCalls: async (calls) => calls,
				onActivity: vi.fn(),
			},
		}));

		const mainRequest = webSubmit.mock.calls[0]?.[0];
		const mainPromptTokens = Math.max(1, Math.ceil(
			((mainRequest?.systemPrompt.length ?? 0) + (mainRequest?.userPrompt.length ?? 0)) / 4,
		));
		const mainCompletionTokens = Math.ceil('Web answer'.length / 4);
		const readerPromptTokens = Math.ceil(('1234'.length + '12345678'.length) / 4);
		const readerCompletionTokens = Math.ceil(('1234'.length + '12'.length) / 4);
		const promptTokens = mainPromptTokens + readerPromptTokens;
		const completionTokens = mainCompletionTokens + readerCompletionTokens;
		expect(result.usage).toEqual({
			promptTokens,
			completionTokens,
			totalTokens: promptTokens + completionTokens,
			source: 'estimated',
		});
	});

	it('does not silently use ordinary chat when web support is unavailable', async () => {
		const ordinaryRequest = successfulRequest();
		const coordinator = new ReadOnlyRequestCoordinator({
			provider,
			loadAdditionalNotes: makeAdditionalNotesLoader(),
			loadInstructions: async () => ({ skillTexts: new Map() }),
			request: ordinaryRequest,
		});

		await expect(coordinator.submit(makeSubmission({
			webSearch: {
				mode: 'auto',
				maxToolCalls: 8,
				maxContentCharactersPerCall: 20000,
				reviewCalls: async (calls) => calls,
				onActivity: vi.fn(),
			},
		}))).rejects.toThrow('Online search is not available');
		expect(ordinaryRequest).not.toHaveBeenCalled();
	});
});

describe('authoritative assembled-request capacity checks', () => {
	it('rejects an oversized focused Chat request with read-only guidance before transport', async () => {
		const { context, selectedText } = makeFocusedContext();
		const submission = makeSubmission({
			context,
			chatTarget: 'selection',
			prompt: 'Discuss the focus.',
		});
		const probe = makeCoordinator();
		await probe.coordinator.submit(submission);
		const focusedRequest = requireRequest(probe.request.mock.calls[0]?.[0]);
		expect(focusedRequest.userPrompt).toBe(expectedFocusedPrompt(
			context,
			selectedText,
			'Discuss the focus.',
		));
		const inputTokens = requestTokens(focusedRequest);
		const capacity = capacityProviderForTokens(inputTokens);
		const effectiveInputTokens = inputTokens - 1;
		const { coordinator, loadAdditionalNotes, loadInstructions, request } =
			makeCoordinator(successfulRequest(), { skillTexts: new Map() }, capacity);

		const error = await coordinator
			.submit(makeSubmission({
				context,
				chatTarget: 'selection',
				prompt: 'Discuss the focus.',
			}))
			.catch((thrown: unknown) => thrown);

		expect(error).toBeInstanceOf(ContextCapacityError);
		expect(error).toMatchObject({
			code: 'context-capacity-exceeded',
			details: { kind: 'read-only', inputTokens, effectiveInputTokens },
		});
		expect(loadAdditionalNotes).toHaveBeenCalledOnce();
		expect(loadInstructions).toHaveBeenCalledOnce();
		expect(request).not.toHaveBeenCalled();
	});

	it('rejects an oversized read-only request after fresh additional-note reads without calling the provider', async () => {
		const largeNote = makeAdditionalNote({
			markdown: 'Additional detail line.\n'.repeat(500),
		});
		const baseProbe = makeCoordinator();
		await baseProbe.coordinator.submit(makeSubmission());
		const baseTokens = requestTokens(
			requireRequest(baseProbe.request.mock.calls[0]?.[0]),
		);

		const noteProbe = makeCoordinator();
		noteProbe.loadAdditionalNotes.mockResolvedValue([largeNote]);
		await noteProbe.coordinator.submit(
			makeSubmission({ additionalNotePaths: ['Reference.md'] }),
		);
		const grownTokens = requestTokens(
			requireRequest(noteProbe.request.mock.calls[0]?.[0]),
		);
		expect(grownTokens).toBeGreaterThan(baseTokens);

		const capacity = capacityProviderForTokens(grownTokens);
		const effectiveInputTokens = grownTokens - 1;
		expect(baseTokens).toBeLessThan(effectiveInputTokens);

		const { coordinator, loadAdditionalNotes, loadInstructions, request } =
			makeCoordinator(
				successfulRequest(),
				{ skillTexts: new Map() },
				capacity,
			);
		loadAdditionalNotes.mockResolvedValue([largeNote]);
		const submission = makeSubmission({ additionalNotePaths: ['Reference.md'] });
		const originalSource = submission.context.sourceText;

		const error = await coordinator
			.submit(submission)
			.catch((thrown: unknown) => thrown);

		expect(error).toBeInstanceOf(ContextCapacityError);
		expect(error).toMatchObject({
			code: 'context-capacity-exceeded',
			details: {
				kind: 'read-only',
				inputTokens: grownTokens,
				effectiveInputTokens,
			},
		});
		expect((error as Error).message).toContain(
			'Reduce context, chat history, additional notes, or Web output.',
		);
		expect((error as Error).message).not.toContain('Additional detail line.');
		expect(loadAdditionalNotes).toHaveBeenCalledOnce();
		expect(loadInstructions).toHaveBeenCalledOnce();
		expect(request).not.toHaveBeenCalled();
		expect(submission.callbacks.onContent).not.toHaveBeenCalled();
		expect(submission.context.sourceText).toBe(originalSource);
	});

	it('counts freshly loaded instructions and skills in the assembled read-only request', async () => {
		const instructions: InstructionPromptParts = {
			agentText: 'Agent instructions',
			skillTexts: new Map([
				['skills/large/SKILL.md', 'Skill guidance line.\n'.repeat(2000)],
			]),
		};
		const baseProbe = makeCoordinator();
		await baseProbe.coordinator.submit(makeSubmission());
		const baseTokens = requestTokens(
			requireRequest(baseProbe.request.mock.calls[0]?.[0]),
		);

		const largeProbe = makeCoordinator(successfulRequest(), instructions);
		await largeProbe.coordinator.submit(makeSubmission());
		const grownTokens = requestTokens(
			requireRequest(largeProbe.request.mock.calls[0]?.[0]),
		);
		expect(grownTokens).toBeGreaterThan(baseTokens);

		const capacity = capacityProviderForTokens(grownTokens);
		const { coordinator, loadInstructions, request } = makeCoordinator(
			successfulRequest(),
			instructions,
			capacity,
		);

		const error = await coordinator
			.submit(makeSubmission())
			.catch((thrown: unknown) => thrown);

		expect(error).toBeInstanceOf(ContextCapacityError);
		expect(error).toMatchObject({
			code: 'context-capacity-exceeded',
			details: { kind: 'read-only', inputTokens: grownTokens },
		});
		expect(loadInstructions).toHaveBeenCalledOnce();
		expect(request).not.toHaveBeenCalled();
	});

	it('counts retained ready history in the assembled read-only request', async () => {
		const history: ProviderHistoryMessage[] = Array.from(
			{ length: 20 },
			(_, index) => ({
				role: index % 2 === 0 ? 'user' : 'assistant',
				content: `History ${index}. `.repeat(40),
				mode: 'ask',
				origin: index % 2 === 0 ? 'user' : 'model',
			}),
		);
		const baseProbe = makeCoordinator();
		await baseProbe.coordinator.submit(makeSubmission());
		const baseTokens = requestTokens(
			requireRequest(baseProbe.request.mock.calls[0]?.[0]),
		);

		const historyProbe = makeCoordinator();
		await historyProbe.coordinator.submit(makeSubmission({ history }));
		const grownTokens = requestTokens(
			requireRequest(historyProbe.request.mock.calls[0]?.[0]),
		);
		expect(grownTokens).toBeGreaterThan(baseTokens);

		const capacity = capacityProviderForTokens(grownTokens);
		const { coordinator, request } = makeCoordinator(
			successfulRequest(),
			{ skillTexts: new Map() },
			capacity,
		);

		const error = await coordinator
			.submit(makeSubmission({ history }))
			.catch((thrown: unknown) => thrown);

		expect(error).toBeInstanceOf(ContextCapacityError);
		expect(error).toMatchObject({
			code: 'context-capacity-exceeded',
			details: { kind: 'read-only', inputTokens: grownTokens },
		});
		expect(request).not.toHaveBeenCalled();
	});

	it('rejects an oversized read-only request before calling the Web coordinator', async () => {
		const submission = makeSubmission({
			webSearch: {
				mode: 'auto',
				maxToolCalls: 8,
				maxContentCharactersPerCall: 20000,
				reviewCalls: async (calls) => calls,
				onActivity: vi.fn(),
			},
		});
		const probe = makeCoordinator();
		await probe.coordinator.submit(makeSubmission());
		const requestTokens = accountRequestCharacters(
			requireRequest(probe.request.mock.calls[0]?.[0]),
		).estimatedInputTokens;

		const webSubmit = vi.fn(async (): Promise<WebToolLoopResult> => {
			throw new Error('Web coordinator must not run.');
		});
		const coordinator = new ReadOnlyRequestCoordinator({
			provider: capacityProviderForTokens(requestTokens),
			loadAdditionalNotes: makeAdditionalNotesLoader(),
			loadInstructions: async () => ({ skillTexts: new Map() }),
			request: successfulRequest(),
			webSearch: { submit: webSubmit },
		});

		const error = await coordinator
			.submit(submission)
			.catch((thrown: unknown) => thrown);

		expect(error).toBeInstanceOf(ContextCapacityError);
		expect(error).toMatchObject({
			code: 'context-capacity-exceeded',
			details: { kind: 'read-only', inputTokens: requestTokens },
		});
		expect(webSubmit).not.toHaveBeenCalled();
	});

	it('counts the complete full-note source instead of the bounded Markdown window', async () => {
		const sourceText = 'Full note body line.\n'.repeat(2000);
		const boundedMarkdown = 'Bounded window only.';
		const fullContext = makeContext({
			sourceText,
			markdown: boundedMarkdown,
		});

		const fullProbe = makeEditCoordinator(editRequest('[]'));
		await fullProbe.coordinator.submit(makeEditSubmission({ context: fullContext }));
		const fullTokens = requestTokens(
			requireRequest(fullProbe.request.mock.calls[0]?.[0]),
		);

		const boundedProbe = makeEditCoordinator(editRequest('[]'));
		await boundedProbe.coordinator.submit(
			makeEditSubmission({
				context: makeContext({
					sourceText: boundedMarkdown,
					markdown: boundedMarkdown,
				}),
			}),
		);
		const boundedTokens = requestTokens(
			requireRequest(boundedProbe.request.mock.calls[0]?.[0]),
		);
		expect(fullTokens).toBeGreaterThan(boundedTokens);
		expect(
			requireRequest(fullProbe.request.mock.calls[0]?.[0]).userPrompt,
		).toContain(sourceText);

		const capacity = capacityProviderForTokens(fullTokens);
		const { coordinator, writer } = makeEditCoordinator(
			editRequest('[]'),
			sourceText,
			capacity,
		);
		const submission = makeEditSubmission({ context: fullContext });
		const originalSource = submission.context.sourceText;

		const error = await coordinator
			.submit(submission)
			.catch((thrown: unknown) => thrown);

		expect(error).toBeInstanceOf(ContextCapacityError);
		expect(error).toMatchObject({
			code: 'context-capacity-exceeded',
			details: {
				kind: 'full-note',
				inputTokens: fullTokens,
				effectiveInputTokens: fullTokens - 1,
			},
		});
		expect((error as Error).message).toContain('Use a smaller selection.');
		expect((error as Error).message).not.toContain('Full note body line.');
		expect(writer.readCurrentText).not.toHaveBeenCalled();
		expect(writer.write).not.toHaveBeenCalled();
		expect(submission.context.sourceText).toBe(originalSource);
	});

	it('fails terminally when correction growth exceeds capacity and succeeds after raising it', async () => {
		const sourceText = '# Note\nOriginal text';
		const invalidResponse = 'not-json';
		const validResponse = JSON.stringify([
			{ type: 'replace', target: 'Original', replacement: 'Edited' },
		]);

		const probe = vi.fn(async (
			_request: AiProviderRequest,
			_callbacks: { onEvent(event: StreamEvent): void },
			_signal: AbortSignal,
		): Promise<StreamResult> => {
			if (probe.mock.calls.length === 1) {
				return { content: invalidResponse, reasoning: '' };
			}
			throw new Error('Probe stop.');
		});
		const { coordinator: probeCoordinator } = makeEditCoordinator(
			probe,
			sourceText,
		);
		await expect(
			probeCoordinator.submit(makeEditSubmission()),
		).rejects.toThrow('Probe stop.');

		const firstTokens = requestTokens(
			requireRequest(probe.mock.calls[0]?.[0]),
		);
		const correctionTokens = requestTokens(
			requireRequest(probe.mock.calls[1]?.[0]),
		);
		expect(correctionTokens).toBeGreaterThan(firstTokens);
		const capacity = capacityProviderForTokens(correctionTokens);
		expect(firstTokens).toBeLessThan(correctionTokens - 1);

		const fetchMock = vi.fn(async () => sseResponse(invalidResponse));
		vi.stubGlobal('fetch', fetchMock);
		const transportRequest = vi.fn(requestAiResponse);
		const { coordinator, writer } = makeEditCoordinator(
			transportRequest,
			sourceText,
			capacity,
		);
		const submission = makeEditSubmission();
		const originalSource = submission.context.sourceText;

		const error = await coordinator
			.submit(submission)
			.catch((thrown: unknown) => thrown);

		expect(error).toBeInstanceOf(ContextCapacityError);
		expect(error).toMatchObject({
			code: 'context-capacity-exceeded',
			details: {
				kind: 'transport',
				inputTokens: correctionTokens,
				effectiveInputTokens: correctionTokens - 1,
			},
		});
		expect(transportRequest).toHaveBeenCalledTimes(2);
		expect(fetchMock).toHaveBeenCalledOnce();
		expect(writer.readCurrentText).not.toHaveBeenCalled();
		expect(writer.write).not.toHaveBeenCalled();
		expect(submission.context.sourceText).toBe(originalSource);

		const retryFetch = vi.fn()
			.mockImplementationOnce(async () => sseResponse(invalidResponse))
			.mockImplementationOnce(async () => sseResponse(validResponse));
		vi.stubGlobal('fetch', retryFetch);
		const retryRequest = vi.fn(requestAiResponse);
		const retry = makeEditCoordinator(
			retryRequest,
			sourceText,
			capacityProviderForTokens(correctionTokens, -50),
		);

		const result = await retry.coordinator.submit(makeEditSubmission());

		expect(result).toMatchObject({ applied: true, changeCount: 1 });
		expect(retryFetch).toHaveBeenCalledTimes(2);
		expect(retry.writer.write).toHaveBeenCalledExactlyOnceWith(
			submission.context.file,
			'# Note\n{author="Emend"~~Original~>Edited~~} text',
		);
	});
});

describe('capacity abort precedence in coordinators', () => {
	it('lets an abort during additional-note loading win over the capacity error', async () => {
		const controller = new AbortController();
		const { coordinator, loadAdditionalNotes, request } = makeCoordinator(
			successfulRequest(),
			{ skillTexts: new Map() },
			capacityProviderForTokens(1),
		);
		loadAdditionalNotes.mockImplementation(async () => {
			controller.abort();
			return [];
		});

		const error = await coordinator
			.submit(makeSubmission({ signal: controller.signal }))
			.catch((thrown: unknown) => thrown);

		expect(error).not.toBeInstanceOf(ContextCapacityError);
		expect(error).toMatchObject({ name: 'AbortError' });
		expect(loadAdditionalNotes).toHaveBeenCalledOnce();
		expect(request).not.toHaveBeenCalled();
	});

	it('lets an abort during instruction loading win over a full-note capacity error', async () => {
		const controller = new AbortController();
		const {
			coordinator,
			loadAdditionalNotes,
			loadInstructions,
			request,
			writer,
		} = makeEditCoordinator(
			successfulRequest(),
			'# Note\nOriginal text',
			capacityProviderForTokens(1),
		);
		loadInstructions.mockImplementation(async () => {
			controller.abort();
			return { skillTexts: new Map() };
		});

		const error = await coordinator
			.submit(makeEditSubmission({ signal: controller.signal }))
			.catch((thrown: unknown) => thrown);

		expect(error).not.toBeInstanceOf(ContextCapacityError);
		expect(error).toMatchObject({ name: 'AbortError' });
		expect(loadAdditionalNotes).toHaveBeenCalledOnce();
		expect(loadInstructions).toHaveBeenCalledOnce();
		expect(request).not.toHaveBeenCalled();
		expect(writer.readCurrentText).not.toHaveBeenCalled();
		expect(writer.write).not.toHaveBeenCalled();
	});
});
