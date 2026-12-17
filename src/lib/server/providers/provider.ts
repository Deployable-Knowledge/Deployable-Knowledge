import { reasoningEffortForBudget, type ReasoningEffort } from '#lib/constants';
import { parseJson } from '#lib/server/utils/values';
import type { LlamaGpuMode } from '#lib/types';

export type ProviderChatOptions = {
	contextTokens: number;
	temperature?: number;
	topK?: number;
	maxTokens?: number;
	reasoningBudget?: number;
	gpuMode?: LlamaGpuMode;
	tools?: ProviderToolDefinition[];
	signal?: AbortSignal;
};

export type ProviderToolCallOptions = Pick<
	ProviderChatOptions,
	'contextTokens' | 'temperature' | 'topK' | 'maxTokens' | 'gpuMode' | 'signal'
>;

export type ProviderToolDefinition = {
	type: 'function';
	function: {
		name: string;
		description: string;
		parameters: Record<string, unknown>;
	};
};

export type ProviderToolCall = {
	id: string;
	type: 'function';
	function: {
		name: string;
		arguments: string;
	};
};

export type ProviderChatMessage = {
	role: 'system' | 'user' | 'assistant' | 'tool';
	content: string | null;
	reasoning_content?: string;
	tool_calls?: ProviderToolCall[];
	tool_call_id?: string;
	name?: string;
};

export type ProviderProgress = {
	kind: 'thinking' | 'text';
	text: string;
};

export type ProviderReply = {
	content: string | null;
	thinking: string | null;
	toolCalls: ProviderToolCall[];
};

export type ProviderEffort = Exclude<ReasoningEffort, 'default'>;

export abstract class Provider {
	abstract id: string;
	abstract name: string;

	abstract complete(
		model: string,
		messages: ProviderChatMessage[],
		options: ProviderChatOptions,
		onProgress: (progress: ProviderProgress) => void
	): Promise<ProviderReply>;

	async callTool(
		model: string,
		messages: ProviderChatMessage[],
		tool: ProviderToolDefinition,
		options: ProviderToolCallOptions
	): Promise<unknown> {
		const reply = await this.complete(
			model,
			messages,
			{ ...options, tools: [tool] },
			() => undefined
		);
		const call = reply.toolCalls.find(({ function: fn }) => fn.name === tool.function.name);
		if (!call) throw new Error(`The model did not call ${tool.function.name}.`);
		return parseJson(call.function.arguments);
	}

	abstract models(): Promise<string[]>;

	abstract contextWindow(model: string): Promise<number | null>;
}

export function requestedEffort(options: ProviderChatOptions): ProviderEffort | undefined {
	const budget = options.reasoningBudget;
	if (budget === undefined || budget <= 0) return undefined;

	const effort = reasoningEffortForBudget(budget);
	return effort === 'default' ? undefined : effort;
}
