import type { ToolExecutionResult } from './types';

export function createToolResult<TData>(
	data: TData,
	options: {
		isError?: boolean;
		content?: string;
	} = {}
): ToolExecutionResult<TData> {
	return {
		content: options.content ?? JSON.stringify(data),
		data,
		...(options.isError ? { isError: true } : {})
	};
}
