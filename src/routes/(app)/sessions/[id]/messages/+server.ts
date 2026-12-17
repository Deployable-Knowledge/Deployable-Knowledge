import { eq } from 'drizzle-orm';
import {
	DEFAULT_ASSISTANT_CONFIG,
	DEFAULT_PROMPT_TEMPLATE,
	HISTORY_TURNS_MAX,
	HISTORY_TURNS_MIN,
	LOCAL_MODEL_PROVIDER_ID,
	NEW_CHAT_TITLE
} from '#lib/constants';
import { RetrievalMode } from '#lib/enums';
import type {
	AgentProgressEvent,
	ApiChatMessageRequest,
	ApiChatStreamEvent,
	ApiNotebookChatMessageRequest,
	AssistantMessageMetadata,
	AssistantProfile,
	UserMessageMetadata
} from '#lib/types';
import { clampAgentMaxTurns, runAgent } from '#lib/server/agent/runner';
import { runAutoSearch } from '#lib/server/chat/auto-search';
import {
	createDocumentMessages,
	createNotebookMessages
} from '#lib/server/chat/build-chat-messages';
import { generateChatTitle } from '#lib/server/chat/generate-chat-title';
import { getNotebookSourceExcerpts } from '#lib/server/chat/notebook-context';
import { db } from '#lib/server/database/database';
import { promptTemplates } from '#lib/server/database/schema';
import { createLogger } from '#lib/server/logging';
import { getActiveProfile } from '#lib/server/profiles/active-profile';
import { resolveModelConfig } from '#lib/server/providers/model-config';
import { findProvider } from '#lib/server/providers/registry';
import type { ProviderChatOptions } from '#lib/server/providers/provider';
import {
	DocumentsRepository,
	SessionsRepository,
	SkillsRepository
} from '#lib/server/repositories';
import { toolRegistry } from '#lib/server/tools';
import { CitationSelector } from '#lib/server/tools/citations';
import { readGoals } from '#lib/server/tools/goals';
import type { ToolExecutionContext } from '#lib/server/tools/types';
import { ndjsonTaskResponse } from '#lib/server/utils/ndjson-response';
import { clampInteger } from '#lib/server/utils/values';
import type { RequestHandler } from './$types';

const log = createLogger('chat');

export const POST: RequestHandler = async ({ params, request }) => {
	const body = (await request.json()) as ApiChatMessageRequest;
	const message = body.message.trim();
	const modelId = body.model_id.trim();
	const providerId = body.provider_id.trim();
	if (!message || !modelId || !providerId) {
		return Response.json({ error: 'Invalid request body' }, { status: 400 });
	}

	const provider = await findProvider(providerId);
	if (!provider) {
		return Response.json(
			{ error: 'The selected provider no longer exists. Choose another model in settings.' },
			{ status: 404 }
		);
	}

	const skill = body.skill_id ? ((await SkillsRepository.find(body.skill_id)) ?? null) : null;
	if (body.skill_id && !skill) {
		return Response.json({ error: 'The selected skill no longer exists.' }, { status: 404 });
	}

	const includeLocalOnly = provider.id === LOCAL_MODEL_PROVIDER_ID;
	const profile = await getActiveProfile();
	const session = await SessionsRepository.find(params.id);
	if (session?.localOnly && !includeLocalOnly) {
		return Response.json(
			{
				error:
					'This chat used local-only documents, so it can only continue with a llama.cpp model. Switch models or start a new chat.'
			},
			{ status: 409 }
		);
	}
	if (!session) await SessionsRepository.create(params.id);
	const history = await SessionsRepository.listMessages(params.id);
	const shouldGenerateTitle =
		!history.length &&
		(!session || session.title.trim().toLowerCase() === NEW_CHAT_TITLE.toLowerCase());

	const invocableSkills = (await SkillsRepository.list()).filter(
		(candidate) => candidate.modelInvocable && candidate.id !== skill?.id
	);
	const toolNames = resolveToolNames(body, profile).filter(
		(name) => name !== 'use_skill' || invocableSkills.length > 0
	);
	const skillCatalog = toolNames.includes('use_skill') ? invocableSkills : [];
	const maxToolTurns = clampAgentMaxTurns(body.agent_max_turns);
	const historyTurns = clampInteger(
		body.history_turns,
		HISTORY_TURNS_MIN,
		HISTORY_TURNS_MAX,
		DEFAULT_ASSISTANT_CONFIG.historyTurns
	);

	const retrievalMode =
		Object.values(RetrievalMode).find((mode) => mode === profile?.retrievalMode) ??
		DEFAULT_ASSISTANT_CONFIG.retrievalMode;

	const modelConfig = await resolveModelConfig(provider, modelId);
	const abortController = new AbortController();
	const options: ProviderChatOptions = {
		contextTokens: modelConfig.contextTokens,
		temperature: modelConfig.temperature,
		topK: modelConfig.topK,
		maxTokens: modelConfig.maxTokens,
		reasoningBudget:
			typeof body.reasoning_budget === 'number'
				? Math.max(-1, Math.floor(body.reasoning_budget))
				: undefined,
		gpuMode: profile?.gpuMode ?? 'auto',
		signal: abortController.signal
	};

	const ragScope = body.conversational
		? { ragTopK: profile?.ragTopK ?? DEFAULT_ASSISTANT_CONFIG.ragTopK }
		: { ragTopK: body.rag_top_k, documentIds: body.document_ids };
	const citations = new CitationSelector({
		provider,
		model: modelId,
		question: message,
		options,
		includeLocalOnly
	});
	const toolContext: ToolExecutionContext = {
		retrievalMode,
		includeLocalOnly,
		skills: skillCatalog,
		citations,
		signal: abortController.signal,
		...ragScope
	};

	if (includeLocalOnly && (await DocumentsRepository.hasLocalOnly(toolContext.documentIds))) {
		await SessionsRepository.markLocalOnly(params.id);
	}

	const autoSearchEnabled =
		!body.conversational && body.search_enabled !== false && !toolNames.includes('search');

	const userMetadata: UserMessageMetadata | null = skill
		? { skill: { id: skill.id, name: skill.name } }
		: null;
	const createdAt = new Date();
	let partialContent = '';
	let finished = false;
	let persistence: Promise<boolean> | undefined;
	// Runs at most once: either when the answer completes or, if the client
	// disconnects first, with whatever text had streamed by then.
	const persistTurn = (assistantContent: string, metadata: AssistantMessageMetadata | null) =>
		(persistence ??= SessionsRepository.appendTurn({
			sessionId: params.id,
			userMessage: message,
			userMetadata,
			assistantContent,
			metadata,
			createdAt
		}).catch((cause: unknown) => {
			log.error('Chat turn could not be saved', {}, cause);
			return false;
		}));

	const generate = async (emit: (event: ApiChatStreamEvent) => void): Promise<void> => {
		const started = Date.now();
		const send = (event: ApiChatStreamEvent) => {
			if (event.type === 'text') partialContent += event.delta;
			if (event.type === 'text-reset') partialContent = '';
			emit(event);
		};
		const onProgress = (progress: AgentProgressEvent) => {
			send({ type: 'agent', progress });
			if (
				progress.kind === 'tool' &&
				progress.status === 'completed' &&
				progress.name === 'goals'
			) {
				send({ type: 'goals', goals: readGoals(toolContext) });
			}
		};

		const autoSearch = autoSearchEnabled
			? await runAutoSearch(message, toolContext, onProgress)
			: null;
		const chat = {
			history,
			historyTurns,
			userMessage: message,
			toolNames,
			maxToolTurns,
			skill,
			skillCatalog
		};
		const messages = body.conversational
			? createNotebookMessages({ ...chat, context: await notebookContext(body, includeLocalOnly) })
			: createDocumentMessages({
					...chat,
					context: autoSearch?.context ?? '',
					systemPrompt: await promptTemplateSystemPrompt(body.prompt_template_id),
					persona: body.persona,
					autoSearch: autoSearchEnabled
				});

		const result = await runAgent({
			provider,
			model: modelId,
			messages,
			chatOptions: options,
			toolNames,
			toolContext,
			maxToolTurns,
			onProgress,
			onText: (delta) => send({ type: 'text', delta }),
			onTextReset: () => send({ type: 'text-reset' })
		});
		abortController.signal.throwIfAborted();

		const references = citations.selected;
		const trace = [...(autoSearch?.trace ?? []), ...result.trace];
		const toolCalls = trace.filter((item) => item.kind === 'tool').length;
		const saved = await persistTurn(result.content, {
			agent: {
				providerId,
				modelId,
				modelTurns: result.modelTurns,
				toolTurns: result.toolTurns,
				trace
			},
			...(references.length ? { citations: references } : {})
		});

		send({ type: 'complete', modelTurns: result.modelTurns, toolCalls, saved });
		log.info('Chat generation completed', {
			durationMs: Date.now() - started,
			model: modelId,
			modelTurns: result.modelTurns,
			provider: providerId,
			toolCalls,
			toolTurns: result.toolTurns,
			citations: references.length
		});

		if (!shouldGenerateTitle || !saved || abortController.signal.aborted) return;
		try {
			const title = await generateChatTitle(
				skill ? `${skill.name}: ${message}` : message,
				provider,
				modelId,
				options
			);
			await SessionsRepository.rename(params.id, title);
			send({ type: 'title', title });
		} catch (cause) {
			log.warn('Conversation title generation failed', { model: modelId }, cause);
		}
	};

	return ndjsonTaskResponse<ApiChatStreamEvent>(
		log,
		'Chat generation',
		async (emit) => {
			try {
				await generate(emit);
			} catch (error) {
				if (abortController.signal.aborted) return;
				throw error;
			} finally {
				finished = true;
			}
		},
		(error) => ({ type: 'error', message: error instanceof Error ? error.message : String(error) }),
		() => {
			if (!finished) log.info('Chat generation cancelled');
			abortController.abort();
			void persistTurn(partialContent, null);
		}
	);
};

function resolveToolNames(body: ApiChatMessageRequest, profile: AssistantProfile | null): string[] {
	if (body.tools_enabled === false) return [];
	const enabled = toolRegistry.filterIds(body.enabled_tools ?? profile?.enabledTools);
	return toolRegistry
		.idsForMode(body.conversational ? 'notebook' : 'document')
		.filter((name) => enabled.includes(name));
}

async function notebookContext(
	body: ApiNotebookChatMessageRequest,
	includeLocalOnly: boolean
): Promise<string> {
	const parts = [body.context];
	if (body.notebook_id) {
		parts.push(await getNotebookSourceExcerpts(body.notebook_id, includeLocalOnly));
	}
	return parts.filter(Boolean).join('\n\n');
}

async function promptTemplateSystemPrompt(id: string | null): Promise<string> {
	const template = id
		? await db.select().from(promptTemplates).where(eq(promptTemplates.id, id)).get()
		: undefined;
	return template?.systemPrompt ?? DEFAULT_PROMPT_TEMPLATE.systemPrompt;
}
