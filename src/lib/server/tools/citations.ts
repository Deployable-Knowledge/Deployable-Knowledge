import { createLogger } from '#lib/server/logging';
import type {
	Provider,
	ProviderToolCallOptions,
	ProviderToolDefinition
} from '#lib/server/providers/provider';
import { getChunkPositions } from '#lib/server/rag/search/chunk-positions';
import { buildSources } from '#lib/server/rag/search/retrieve-rag-context';
import { ChunksRepository } from '#lib/server/repositories/chunks.repository';
import { compactText, readObject } from '#lib/server/utils/values';
import { RAG_CHUNK_CHARACTER_LIMIT } from '#lib/constants';
import type { DocumentSource } from '#lib/types';

type Candidate = {
	id: string;
	source: DocumentSource;
	text: string;
};

const NO_SOURCE = 'none';

const log = createLogger('chat');

export class CitationSelector {
	readonly #provider: Provider;
	readonly #model: string;
	readonly #question: string;
	readonly #options: ProviderToolCallOptions;
	readonly #includeLocalOnly: boolean;
	readonly #considered = new Set<string>();
	readonly #selected: DocumentSource[] = [];

	constructor({
		provider,
		model,
		question,
		options,
		includeLocalOnly
	}: {
		provider: Provider;
		model: string;
		question: string;
		options: ProviderToolCallOptions;
		includeLocalOnly: boolean;
	}) {
		this.#provider = provider;
		this.#model = model;
		this.#question = question;
		this.#options = options;
		this.#includeLocalOnly = includeLocalOnly;
	}

	get selected(): DocumentSource[] {
		return [...this.#selected];
	}

	async select(chunkIds: readonly string[]): Promise<void> {
		const fresh = [...new Set(chunkIds)].filter((chunkId) => !this.#considered.has(chunkId));
		for (const chunkId of fresh) this.#considered.add(chunkId);

		const candidates = await loadCandidates(fresh, this.#includeLocalOnly);
		if (!candidates.length) return;

		try {
			const argumentsValue = await this.#provider.callTool(
				this.#model,
				[{ role: 'user', content: citePrompt(this.#question, candidates) }],
				citeDefinition(candidates),
				this.#options
			);
			const chosen = readObject(argumentsValue).ids;
			const chosenIds = Array.isArray(chosen) ? chosen : [];
			this.#selected.push(
				...candidates.filter(({ id }) => chosenIds.includes(id)).map(({ source }) => source)
			);
		} catch (error) {
			this.#options.signal?.throwIfAborted();
			log.warn('Choosing the cited sources failed', { model: this.#model }, error);
		}
	}
}

async function loadCandidates(
	chunkIds: readonly string[],
	includeLocalOnly: boolean
): Promise<Candidate[]> {
	const matches = await ChunksRepository.findSearchMatches(chunkIds, includeLocalOnly);
	const matchesById = new Map(matches.map((match) => [match.chunkId, match]));
	const ordered = chunkIds.flatMap((chunkId) => matchesById.get(chunkId) ?? []);
	const sources = buildSources(ordered, await getChunkPositions(ordered));
	return ordered.map((match, index) => ({
		id: `S${index + 1}`,
		source: sources[index],
		text: compactText(match.content, RAG_CHUNK_CHARACTER_LIMIT)
	}));
}

function citePrompt(question: string, candidates: Candidate[]): string {
	return [
		`Question: ${question}`,
		'',
		'Search results:',
		...candidates.map(({ id, source, text }) => `${id} (${source.title}): ${text}`),
		'',
		`Call cite with the ids of the search results that contain information answering the question. Choose "${NO_SOURCE}" only if none of them do.`
	].join('\n');
}

function citeDefinition(candidates: Candidate[]): ProviderToolDefinition {
	return {
		type: 'function',
		function: {
			name: 'cite',
			description:
				'List the search results that answer the question. They are shown as the references of the answer.',
			parameters: {
				type: 'object',
				properties: {
					ids: {
						type: 'array',
						items: { enum: [...candidates.map(({ id }) => id), NO_SOURCE] },
						minItems: 1,
						maxItems: candidates.length,
						description: `The ids of the results that answer the question, or "${NO_SOURCE}" if none of them do.`
					}
				},
				required: ['ids'],
				additionalProperties: false
			}
		}
	};
}
