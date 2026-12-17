import type { RagRetrievalMode } from '../rag/search/retrieve-rag-context';
import type { AgentGoal, ApiAgentTool, Skill } from '#lib/types';
import type { CitationSelector } from './citations';

export type ToolExecutionContext = {
	[key: string]: unknown;
	citations?: CitationSelector;
	documentIds?: string[];
	includeLocalOnly?: boolean;
	retrievalMode?: RagRetrievalMode;
	ragTopK?: number;
	maxSearchTopK?: number;
	timeZone?: string;
	now?: () => Date;
	goals?: AgentGoal[];
	skills?: Skill[];
	signal?: AbortSignal;
};

export type ToolExecutionResult<TData = unknown> = {
	content: string;
	data?: TData;
	isError?: boolean;
};

export type AgentToolDefinition = {
	description: string;
	parameters: Record<string, unknown>;
};

export type AgentTool<TData = unknown> = ApiAgentTool & {
	definition: AgentToolDefinition;
	instructions?: string;
	keepResultOnCompact?: boolean;
	execute(
		argumentsValue: unknown,
		context: ToolExecutionContext
	): Promise<ToolExecutionResult<TData>>;
};
