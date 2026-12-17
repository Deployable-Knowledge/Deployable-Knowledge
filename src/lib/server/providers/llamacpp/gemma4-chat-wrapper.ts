import {
	ChatWrapper,
	LlamaText,
	SpecialToken,
	SpecialTokensText,
	type ChatModelFunctions,
	type ChatWrapperGenerateContextStateOptions,
	type ChatWrapperGeneratedContextState,
	type ChatWrapperSettings
} from 'node-llama-cpp';

type Mapping = Record<string, unknown>;

const STRING_DELIMITER = new SpecialTokensText('<|"|>');
const TOOL_RESPONSE_START = new SpecialTokensText('<|tool_response>');
const THOUGHT_PREFIX = new SpecialTokensText('<|channel>thought\n');
const SCHEMA_KEYWORDS = new Set(['description', 'type', 'properties', 'required', 'nullable']);

export class Gemma4TemplateChatWrapper extends ChatWrapper {
	override readonly wrapperName = 'Gemma 4';
	override readonly settings: ChatWrapperSettings = {
		supportsSystemMessages: true,
		functions: {
			call: {
				optionalPrefixSpace: false,
				prefix: LlamaText(new SpecialTokensText('<|tool_call>call:')),
				paramsPrefix: '',
				suffix: LlamaText(new SpecialTokensText('<tool_call|>')),
				emptyCallParamsPlaceholder: {}
			},
			result: {
				prefix: 'response:{{functionName}}',
				suffix: LlamaText(new SpecialTokensText('<tool_response|>'))
			},
			parallelism: {
				call: {
					sectionPrefix: '',
					betweenCalls: '',
					sectionSuffix: LlamaText(TOOL_RESPONSE_START)
				},
				result: {
					sectionPrefix: '',
					betweenResults: LlamaText(TOOL_RESPONSE_START),
					sectionSuffix: ''
				}
			}
		},
		segments: {
			reiterateStackAfterFunctionCalls: true,
			thought: {
				prefix: LlamaText(THOUGHT_PREFIX),
				suffix: LlamaText(new SpecialTokensText('<channel|>'))
			}
		}
	};
	readonly #reasoning: boolean;

	constructor({ reasoning }: { reasoning: boolean }) {
		super();
		this.#reasoning = reasoning;
	}

	override generateContextState({
		chatHistory,
		availableFunctions,
		documentFunctionParams
	}: ChatWrapperGenerateContextStateOptions): ChatWrapperGeneratedContextState {
		const [first, ...rest] = chatHistory;
		const history = first?.type === 'system' ? rest : chatHistory;
		const system = LlamaText([
			this.#reasoning ? new SpecialTokensText('<|think|>\n') : '',
			first?.type === 'system' ? LlamaText.fromJSON(first.text) : '',
			this.generateAvailableFunctionsSystemText(availableFunctions ?? {}, {
				documentParams: documentFunctionParams
			})
		]);
		const lastUserIndex = history.findLastIndex((item) => item.type === 'user');

		const turns = history.map((item, index) => {
			const open = index === history.length - 1;
			if (item.type === 'system') return turn('system', LlamaText.fromJSON(item.text), open);
			if (item.type === 'user') return turn('user', LlamaText(item.text), open);

			const response =
				index > lastUserIndex
					? item.response
					: item.response.filter(
							(part) =>
								typeof part === 'string' ||
								part.type !== 'segment' ||
								part.segmentType !== 'thought'
						);
			return turn('model', this.generateModelResponseText(response), open);
		});
		const last = history.at(-1);
		const lastPart = last?.type === 'model' ? last.response.at(-1) : undefined;
		const followsToolResponses = typeof lastPart === 'object' && lastPart.type === 'functionCall';

		return {
			contextText: LlamaText([
				new SpecialToken('BOS'),
				system.values.length > 0 ? turn('system', system, false) : '',
				...turns
			]),
			stopGenerationTriggers: [
				LlamaText(new SpecialToken('EOS')),
				LlamaText(new SpecialToken('EOT')),
				LlamaText(new SpecialTokensText('<turn|>'))
			],
			noPrefixTrigger:
				this.#reasoning && followsToolResponses
					? { type: 'segment', segmentType: 'thought', inject: LlamaText(THOUGHT_PREFIX) }
					: undefined
		};
	}

	override generateAvailableFunctionsSystemText(
		availableFunctions: ChatModelFunctions,
		{ documentParams = true }: { documentParams?: boolean }
	): LlamaText {
		return LlamaText(
			Object.entries(availableFunctions).map(([name, definition]) =>
				LlamaText([
					new SpecialTokensText('<|tool>'),
					formatDeclaration(
						name,
						definition.description ?? '',
						documentParams ? definition.params : undefined
					),
					new SpecialTokensText('<tool|>')
				])
			)
		);
	}

	override generateFunctionCallResult(
		functionName: string,
		_functionParams: unknown,
		result: unknown
	): LlamaText {
		return LlamaText([
			'response:',
			functionName,
			formatArgument(isMapping(result) ? result : { value: result }, false),
			new SpecialTokensText('<tool_response|>')
		]);
	}
}

function turn(role: 'system' | 'user' | 'model', content: LlamaText, open: boolean): LlamaText {
	return LlamaText([
		new SpecialTokensText(`<|turn>${role}\n`),
		content,
		open ? '' : new SpecialTokensText('<turn|>\n')
	]);
}

function formatDeclaration(name: string, description: string, params: unknown): LlamaText {
	const schema = isMapping(params) ? params : {};
	const properties = isMapping(schema.properties) ? schema.properties : {};
	const required = stringList(schema.required);
	const type = typeof schema.type === 'string' ? schema.type.toUpperCase() : '';

	return LlamaText([
		'declaration:',
		name,
		'{description:',
		quoted(description),
		Object.keys(schema).length > 0
			? LlamaText([
					',parameters:{',
					Object.keys(properties).length > 0
						? LlamaText(['properties:{', formatProperties(properties, false), '},'])
						: '',
					required.length > 0 ? LlamaText(['required:', quotedList(required), ',']) : '',
					type ? LlamaText(['type:', quoted(type), '}']) : ''
				])
			: '',
		'}'
	]);
}

function formatProperties(properties: Mapping, skipKeywords: boolean): LlamaText {
	const entries = sortedEntries(properties).filter(
		([key]) => !skipKeywords || !SCHEMA_KEYWORDS.has(key)
	);
	return LlamaText.joinValues(
		',',
		entries.map(([key, value]) =>
			LlamaText([key, ':{', formatProperty(isMapping(value) ? value : {}), '}'])
		)
	);
}

function formatProperty(schema: Mapping): LlamaText {
	const type = typeof schema.type === 'string' ? schema.type.toUpperCase() : '';
	const fields: LlamaText[] = [];

	if (schema.description) {
		fields.push(LlamaText(['description:', quoted(String(schema.description))]));
	}
	if (type === 'STRING' && Array.isArray(schema.enum) && schema.enum.length > 0) {
		fields.push(LlamaText(['enum:', formatArgument(schema.enum, true)]));
	}
	if (type === 'ARRAY' && isMapping(schema.items) && Object.keys(schema.items).length > 0) {
		fields.push(LlamaText(['items:{', formatItems(schema.items), '}']));
	}
	if (schema.nullable) fields.push(LlamaText('nullable:true'));
	if (type === 'OBJECT') {
		const nested = isMapping(schema.properties)
			? formatProperties(schema.properties, false)
			: formatProperties(schema, true);
		fields.push(LlamaText(['properties:{', nested, '}']));

		const required = stringList(schema.required);
		if (required.length > 0) fields.push(LlamaText(['required:', quotedList(required)]));
	}
	fields.push(LlamaText(['type:', quoted(type)]));

	return LlamaText.joinValues(',', fields);
}

function formatItems(items: Mapping): LlamaText {
	const fields = sortedEntries(items)
		.filter(([, value]) => value !== null && value !== undefined)
		.map(([key, value]) => {
			if (key === 'properties') {
				return LlamaText([
					'properties:{',
					isMapping(value) ? formatProperties(value, false) : '',
					'}'
				]);
			}
			if (key === 'required') return LlamaText(['required:', quotedList(stringList(value))]);
			if (key === 'type') {
				const types = Array.isArray(value)
					? value.map((item) => String(item).toUpperCase())
					: String(value).toUpperCase();
				return LlamaText(['type:', formatArgument(types, true)]);
			}
			return LlamaText([key, ':', formatArgument(value, true)]);
		});

	return LlamaText.joinValues(',', fields);
}

function formatArgument(value: unknown, quoteKeys: boolean): LlamaText {
	if (value === null || value === undefined) return LlamaText('null');
	if (typeof value === 'string') return quoted(value);
	if (Array.isArray(value)) {
		return LlamaText([
			'[',
			LlamaText.joinValues(
				',',
				value.map((item) => formatArgument(item, quoteKeys))
			),
			']'
		]);
	}
	if (isMapping(value)) {
		const entries = sortedEntries(value).map(([key, item]) =>
			LlamaText([quoteKeys ? quoted(key) : key, ':', formatArgument(item, quoteKeys)])
		);
		return LlamaText(['{', LlamaText.joinValues(',', entries), '}']);
	}
	return LlamaText(String(value));
}

function quoted(text: string): LlamaText {
	return LlamaText([STRING_DELIMITER, text, STRING_DELIMITER]);
}

function quotedList(items: string[]): LlamaText {
	return LlamaText(['[', LlamaText.joinValues(',', items.map(quoted)), ']']);
}

function stringList(value: unknown): string[] {
	return Array.isArray(value) ? value.map(String) : [];
}

function sortedEntries(mapping: Mapping): [string, unknown][] {
	return Object.entries(mapping).sort(([left], [right]) => {
		const a = left.toLowerCase();
		const b = right.toLowerCase();
		if (a === b) return 0;
		return a < b ? -1 : 1;
	});
}

function isMapping(value: unknown): value is Mapping {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}
