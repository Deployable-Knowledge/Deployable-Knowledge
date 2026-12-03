import type { AgentTraceItem, StoredToolCall } from '#lib/types';

type TraceStatus = NonNullable<AgentTraceItem['status']>;

export function createReasoningTrace(
	id: string,
	output: string,
	status: TraceStatus = 'complete'
): AgentTraceItem {
	return {
		id,
		kind: 'reasoning',
		title: status === 'running' ? 'Thinking…' : 'Thought process',
		output: output.trim(),
		status
	};
}

export function createToolTrace({
	id,
	name,
	argumentsValue,
	resultValue,
	status,
	isError = false
}: {
	id: string;
	name: string;
	argumentsValue: unknown;
	resultValue?: unknown;
	status: TraceStatus;
	isError?: boolean;
}): AgentTraceItem {
	const hasArguments = Object.keys(readObject(argumentsValue)).length > 0;
	return {
		id,
		kind: 'tool',
		...toolLabel(name, argumentsValue, status),
		...(hasArguments ? { input: formatTraceValue(argumentsValue) } : {}),
		output: toolOutput(name, resultValue, status),
		status,
		...(isError ? { isError: true } : {})
	};
}

export function legacyToolCallTrace(call: StoredToolCall, index: number): AgentTraceItem {
	return createToolTrace({
		id: call.id ?? `legacy-tool-${index}`,
		name: call.name,
		argumentsValue: call.arguments ?? {},
		resultValue: call.error || undefined,
		status: call.isError ? 'error' : 'complete',
		isError: call.isError
	});
}

const toolVerbs: Record<string, [string, string]> = {
	search: ['Searching', 'Searched'],
	read_chunks: ['Reading', 'Read'],
	goals: ['Updating goals', 'Updated goals'],
	use_skill: ['Loading skill', 'Loaded skill'],
	get_datetime: ['Checking the date and time', 'Checked the date and time']
};

function toolLabel(
	name: string,
	argumentsValue: unknown,
	status: TraceStatus
): Pick<AgentTraceItem, 'title' | 'target'> {
	const [running, done] = toolVerbs[name] ?? ['Running', 'Ran'];
	const target = toolTarget(name, readObject(argumentsValue));
	return {
		title: status === 'running' ? running : done,
		...(target ? { target } : {})
	};
}

function toolTarget(name: string, args: Record<string, unknown>): string {
	if (name === 'search') return typeof args.query === 'string' ? args.query.trim() : '';
	if (name === 'use_skill') return typeof args.name === 'string' ? args.name : '';
	if (name === 'get_datetime') return '';

	if (name === 'goals') {
		const goals = Array.isArray(args.goals) ? args.goals : [];
		const done = goals.filter((goal) => readObject(goal).done === true).length;
		return goals.length ? `${done}/${goals.length} done` : '';
	}

	if (name === 'read_chunks') {
		const start = Number(args.start) || 0;
		const end = Number(args.end) || start;
		if (start && end > start) return `chunks ${start}–${end}`;
		return start ? `chunk ${start}` : '';
	}

	return name.replaceAll('_', ' ');
}

function toolOutput(name: string, resultValue: unknown, status: TraceStatus): string {
	if (resultValue === undefined) {
		return status === 'running' ? 'Waiting for output…' : 'No output recorded';
	}

	if (name === 'search') return formatSearchResults(resultValue);
	if (name === 'read_chunks') return formatChunkWindow(resultValue);
	if (name === 'goals') return formatGoals(resultValue);
	return formatTraceValue(resultValue);
}

function formatSearchResults(resultValue: unknown): string {
	if (typeof resultValue === 'string') return resultValue.trim() || 'No results';

	const result = readObject(resultValue);
	if (typeof result.context === 'string') {
		return result.context.trim() || 'No results';
	}

	const matches =
		[result.hybrid, result.results, result.sources].find((value) => Array.isArray(value)) ?? [];

	if (matches.length) {
		return matches.map((match, index) => formatSearchMatch(match, index)).join('\n\n');
	}

	if (typeof result.error === 'string') return result.error;
	return 'No results';
}

function formatGoals(resultValue: unknown): string {
	const result = readObject(resultValue);
	if (typeof result.error === 'string') return result.error;

	const goals = Array.isArray(result.goals) ? result.goals : [];
	if (!goals.length) return 'No goals';

	return goals
		.map((value) => {
			const goal = readObject(value);
			const text = typeof goal.text === 'string' ? goal.text : '';
			const answer = typeof goal.answer === 'string' && goal.answer ? ` — ${goal.answer}` : '';
			return `${goal.done === true ? '[x]' : '[ ]'} ${text}${answer}`;
		})
		.join('\n');
}

function formatChunkWindow(resultValue: unknown): string {
	if (typeof resultValue === 'string') return resultValue.trim() || 'No chunks';

	const result = readObject(resultValue);
	if (typeof result.error === 'string') return result.error;

	const chunks = Array.isArray(result.chunks) ? result.chunks : [];
	if (!chunks.length) return 'No chunks';

	const title = typeof result.title === 'string' ? result.title : 'Document';
	const total = typeof result.totalChunks === 'number' ? result.totalChunks : 0;

	return chunks
		.map((value) => {
			const chunk = readObject(value);
			const position = typeof chunk.position === 'number' ? chunk.position : 0;
			const page = typeof chunk.pageIndex === 'number' ? `, page ${chunk.pageIndex + 1}` : '';
			const text = typeof chunk.content === 'string' ? chunk.content : '';
			const heading = total
				? `${title} — chunk ${position} of ${total}${page}`
				: `${title} — chunk ${position}${page}`;
			return `${heading}${text ? `\n${text}` : ''}`;
		})
		.join('\n\n');
}

function firstString(values: unknown[]): string {
	const found = values.find((value) => typeof value === 'string');
	return typeof found === 'string' ? found : '';
}

function formatSearchMatch(value: unknown, index: number): string {
	const match = readObject(value);
	const title = firstString([match.sourceTitle, match.title]) || 'Document';
	const page = typeof match.pageIndex === 'number' ? `, page ${match.pageIndex + 1}` : '';
	const text = firstString([match.content, match.description]);

	return `${index + 1}. ${title}${page}${text ? `\n${text}` : ''}`;
}

export function formatTraceValue(value: unknown): string {
	if (typeof value === 'string') return value;

	try {
		return JSON.stringify(value, null, 2) ?? String(value);
	} catch {
		return String(value);
	}
}

function readObject(value: unknown): Record<string, unknown> {
	return value !== null && typeof value === 'object' && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}
