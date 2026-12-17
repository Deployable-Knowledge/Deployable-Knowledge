import { error } from '@sveltejs/kit';

import type { ApiModelConfigRequest, ModelSettings } from '#lib/types';
import { resolveModelConfig, saveModelConfig } from '#lib/server/providers/model-config';
import type { Provider } from '#lib/server/providers/provider';
import { findProvider } from '#lib/server/providers/registry';
import type { RequestHandler } from './$types';

type ModelConfigBody = Partial<Record<keyof ApiModelConfigRequest, unknown>>;

const SETTING_LABELS: Record<keyof ModelSettings, string> = {
	contextTokens: 'Context size',
	maxTokens: 'Max output tokens',
	temperature: 'Temperature',
	topK: 'Sampling top K'
};

export const GET: RequestHandler = async ({ url }) => {
	const model = url.searchParams.get('model')?.trim() ?? '';
	const provider = await requireModelProvider(url.searchParams.get('provider'), model);

	return Response.json(await resolveModelConfig(provider, model));
};

export const PATCH: RequestHandler = async ({ request }) => {
	const body = (await request.json().catch(() => null)) as ModelConfigBody | null;
	const model = typeof body?.model === 'string' ? body.model.trim() : '';
	const provider = await requireModelProvider(body?.providerId, model);

	return Response.json(await saveModelConfig(provider, model, readSettings(body ?? {})));
};

function readSettings(body: ModelConfigBody): ModelSettings {
	const entries = Object.entries(SETTING_LABELS).map(([key, label]) => {
		const value = body[key as keyof ModelSettings];
		if (typeof value !== 'number' || !Number.isFinite(value)) {
			throw error(400, `${label} must be a number.`);
		}
		return [key, value];
	});
	return Object.fromEntries(entries) as ModelSettings;
}

async function requireModelProvider(providerId: unknown, model: string): Promise<Provider> {
	if (typeof providerId !== 'string' || !providerId || !model) {
		throw error(400, 'A provider and a model are required.');
	}

	const provider = await findProvider(providerId);
	if (!provider) throw error(404, 'Provider not found');
	return provider;
}
