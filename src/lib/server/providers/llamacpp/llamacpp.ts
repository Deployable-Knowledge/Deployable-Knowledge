import { existsSync } from 'node:fs';

import type { ChatHistoryItem, ChatModelFunctions, GbnfJsonSchema } from 'node-llama-cpp';

import { generateToolCallId } from '../endpoint';
import {
	Provider,
	type ProviderChatMessage,
	type ProviderChatOptions,
	type ProviderProgress,
	type ProviderReply,
	type ProviderToolCallOptions,
	type ProviderToolDefinition
} from '../provider';
import { Collector } from '../stream';
import {
	listLocalModelFiles,
	readTrainContextSize,
	resolveLocalModelPath,
	withChat
} from './runtime';

export class LlamaCpp extends Provider {
	override id = 'llamacpp';
	override name = 'Local (llama.cpp)';

	override async complete(
		model: string,
		messages: ProviderChatMessage[],
		options: ProviderChatOptions,
		onProgress: (progress: ProviderProgress) => void
	): Promise<ProviderReply> {
		const modelPath = downloadedModelPath(model);
		const budget = options.reasoningBudget;
		const thoughtTokens = budget !== undefined && budget < 0 ? Infinity : budget;
		const functions =
			options.tools &&
			(Object.fromEntries(
				options.tools.map(({ function: fn }) => [
					fn.name,
					{ description: fn.description, params: fn.parameters }
				])
			) as ChatModelFunctions);
		const collector = new Collector(onProgress);

		const { functionCalls = [] } = await withChat(
			modelPath,
			{
				gpu: options.gpuMode ?? 'auto',
				contextTokens: options.contextTokens,
				thinking: thoughtTokens !== 0,
				signal: options.signal
			},
			(chat) =>
				chat.generateResponse(toChatHistory(messages), {
					functions,
					budgets: thoughtTokens === undefined ? undefined : { thoughtTokens },
					maxTokens:
						options.maxTokens === undefined
							? undefined
							: options.maxTokens + Math.max(0, budget ?? 0),
					temperature: options.temperature,
					topK: options.topK,
					signal: options.signal,
					onResponseChunk(chunk) {
						if (chunk.type === 'segment') collector.thinking(chunk.text);
						else if (chunk.type == null) collector.text(chunk.text);
					}
				})
		);

		functionCalls.forEach((call, index) => {
			collector.toolCall(index, generateToolCallId(), call.functionName);
			collector.toolArguments(index, JSON.stringify(call.params ?? {}));
		});

		return collector.finish();
	}

	override callTool(
		model: string,
		messages: ProviderChatMessage[],
		tool: ProviderToolDefinition,
		options: ProviderToolCallOptions
	): Promise<unknown> {
		return withChat(
			downloadedModelPath(model),
			{
				gpu: options.gpuMode ?? 'auto',
				contextTokens: options.contextTokens,
				thinking: false,
				signal: options.signal
			},
			async (chat) => {
				const grammar = await chat.model.llama.createGrammarForJsonSchema<GbnfJsonSchema>(
					tool.function.parameters as GbnfJsonSchema
				);
				const { response } = await chat.generateResponse(toChatHistory(messages), {
					grammar,
					maxTokens: options.maxTokens,
					temperature: options.temperature,
					topK: options.topK,
					signal: options.signal
				});
				return grammar.parse(response);
			}
		);
	}

	override async models(): Promise<string[]> {
		return listLocalModelFiles();
	}

	override contextWindow(model: string): Promise<number | null> {
		return readTrainContextSize(downloadedModelPath(model));
	}
}

function downloadedModelPath(model: string): string {
	const modelPath = resolveLocalModelPath(model);
	if (!existsSync(modelPath)) throw new Error(`Local model "${model}" is not downloaded.`);
	return modelPath;
}

function toChatHistory(messages: ProviderChatMessage[]): ChatHistoryItem[] {
	const toolResults = new Map(
		messages
			.filter((message) => message.role === 'tool')
			.map((message) => [message.tool_call_id, message.content])
	);

	return messages.flatMap((message): ChatHistoryItem[] => {
		switch (message.role) {
			case 'system':
				return [{ type: 'system', text: message.content ?? '' }];
			case 'user':
				return [{ type: 'user', text: message.content ?? '' }];
			case 'assistant':
				return [
					{
						type: 'model',
						response: [
							...(message.content ? [message.content] : []),
							...(message.tool_calls ?? []).map((call, index) => ({
								type: 'functionCall' as const,
								name: call.function.name,
								params: JSON.parse(call.function.arguments) as unknown,
								result: toolResults.get(call.id) ?? '',
								startsNewChunk: index === 0
							}))
						]
					}
				];
			case 'tool':
				return [];
		}
	});
}
