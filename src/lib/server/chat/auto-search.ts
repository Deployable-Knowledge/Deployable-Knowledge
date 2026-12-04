import { executeToolCall } from '#lib/server/agent/runner';
import type { ToolExecutionContext } from '#lib/server/tools/types';
import { readObject } from '#lib/server/utils/values';
import type { AgentProgressEvent, AgentTraceItem } from '#lib/types';

export type AutoSearchResult = {
	context: string;
	trace: AgentTraceItem[];
};

export async function runAutoSearch(
	query: string,
	toolContext: ToolExecutionContext,
	onProgress: (event: AgentProgressEvent) => void
): Promise<AutoSearchResult> {
	const { result, trace } = await executeToolCall(
		{
			id: 'auto-search-1',
			type: 'function',
			function: { name: 'search', arguments: JSON.stringify({ query }) }
		},
		toolContext,
		onProgress
	);

	const context = readObject(result.data).context;

	return { context: typeof context === 'string' ? context.trim() : '', trace: [trace] };
}
