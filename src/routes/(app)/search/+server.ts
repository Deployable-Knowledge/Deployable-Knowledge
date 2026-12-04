import { DEFAULT_ASSISTANT_CONFIG } from '#lib/constants';
import { createLogger } from '#lib/server/logging';
import { readObject, toolRegistry } from '#lib/server/tools';
import type { RequestHandler } from './$types';

const log = createLogger('search');

export const GET: RequestHandler = async ({ url }) => {
	const query = url.searchParams.get('query') ?? '';
	const requestedTopK = Number.parseInt(
		url.searchParams.get('topK') ?? String(DEFAULT_ASSISTANT_CONFIG.ragTopK),
		10
	);
	const topK = Number.isFinite(requestedTopK)
		? Math.max(1, requestedTopK)
		: DEFAULT_ASSISTANT_CONFIG.ragTopK;
	const documentIds = url.searchParams.getAll('documentIds');
	const docs = documentIds.length ? documentIds : undefined;

	if (!query.trim()) {
		return Response.json({ bm25: [], semantic: [], hybrid: [] });
	}

	const started = Date.now();
	const result = await toolRegistry.execute(
		'search',
		{ query, top_k: topK, searchType: 'all' },
		{ documentIds: docs, includeLocalOnly: true, maxSearchTopK: 100 }
	);

	if (result.isError) {
		log.error('Search failed', { searchMode: 'all' });
		return Response.json(JSON.parse(result.content), { status: 400 });
	}

	const { hybrid } = readObject(result.data);
	log.info('Search completed', {
		durationMs: Date.now() - started,
		resultCount: Array.isArray(hybrid) ? hybrid.length : 0,
		searchMode: 'all'
	});
	return Response.json(result.data);
};
