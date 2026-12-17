import { error } from '@sveltejs/kit';

import type { ApiCustomProviderRequest } from '#lib/types';
import {
	parseCustomProviderRequest,
	toApiProviderInfo
} from '#lib/server/providers/custom-provider-values';
import { forgetContextWindows } from '#lib/server/providers/model-config';
import { findProvider } from '#lib/server/providers/registry';
import { resetEmbeddingProvider } from '#lib/server/rag/embedding-model';
import { CustomProvidersRepository, ModelConfigsRepository } from '#lib/server/repositories';

import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
	const provider = await findProvider(params.id);

	if (!provider) {
		throw error(404, 'Provider not found');
	}

	try {
		return Response.json(await provider.models());
	} catch (cause) {
		const message = cause instanceof Error ? cause.message : String(cause);
		throw error(502, message);
	}
};

export const PATCH: RequestHandler = async ({ params, request }) => {
	const body = (await request.json()) as ApiCustomProviderRequest;
	const { name, baseUrl, apiKey } = parseCustomProviderRequest(body);
	const record = await CustomProvidersRepository.update(params.id, {
		name,
		baseUrl,
		...(apiKey === null ? {} : { apiKey })
	});

	if (!record) {
		throw error(404, 'Provider not found');
	}

	forgetContextWindows(record.id);
	return Response.json(toApiProviderInfo(record));
};

export const DELETE: RequestHandler = async ({ params }) => {
	const record = await CustomProvidersRepository.delete(params.id);

	if (!record) {
		throw error(404, 'Provider not found');
	}

	forgetContextWindows(record.id);
	await ModelConfigsRepository.deleteForProvider(record.id);
	await resetEmbeddingProvider(record.id);
	return Response.json(toApiProviderInfo(record));
};
