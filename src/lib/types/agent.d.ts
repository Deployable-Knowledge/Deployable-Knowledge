import type { Document } from './database';

export interface AgentGoal {
	text: string;
	done: boolean;
	answer?: string;
}

export interface SourceArtifact {
	url?: string;
	title?: string;
	description?: string;
	documentId?: string;
	chunkId?: string;
	sourceType?: Document['sourceType'];
	pageIndex?: number;
	chunkIndex?: number;
	position?: number;
	totalChunks?: number;
}

export type ToolOutput = { id: string; type: 'source'; data: SourceArtifact };

export type AgentOutput = ToolOutput & {
	toolCallId: string;
	toolName: string;
};

export interface StoredToolCall {
	id?: string;
	name: string;
	arguments?: unknown;
	isError?: boolean;
	error?: string;
	outputCount?: number;
}

export interface AgentTraceItem {
	id: string;
	kind: 'reasoning' | 'tool';
	title: string;
	target?: string;
	input?: string;
	output: string;
	status?: 'running' | 'complete' | 'error';
	isError?: boolean;
}

export interface StoredAgentRun {
	providerId?: string;
	modelId?: string;
	modelTurns?: number;
	toolTurns?: number;
	trace?: AgentTraceItem[];
	toolCalls?: StoredToolCall[];
}

export interface AssistantMessageMetadata {
	agent?: StoredAgentRun;
	outputs?: AgentOutput[];
}

export interface UserMessageMetadata {
	skill?: { id: string; name: string };
}

export type AgentProgressEvent =
	| {
			kind: 'model';
			status: 'started' | 'completed';
			requestedTools?: string[];
			trace?: AgentTraceItem;
	  }
	| {
			kind: 'tool';
			status: 'started' | 'completed';
			name: string;
			trace: AgentTraceItem;
	  };
