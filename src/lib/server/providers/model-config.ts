import {
	CONTEXT_TOKENS_MIN,
	DEFAULT_CONTEXT_TOKENS,
	DEFAULT_MODEL_SETTINGS,
	TEMPERATURE_MAX
} from '#lib/constants';
import { createLogger } from '#lib/server/logging';
import { ModelConfigsRepository } from '#lib/server/repositories';
import type { ApiModelConfig, ModelSettings } from '#lib/types';
import type { Provider } from './provider';

const log = createLogger('models');

const contextWindows = new Map<string, Map<string, Promise<number | null>>>();

function detectContextWindow(provider: Provider, model: string): Promise<number | null> {
	const windows = contextWindows.get(provider.id) ?? new Map<string, Promise<number | null>>();
	contextWindows.set(provider.id, windows);

	const known = windows.get(model);
	if (known) return known;

	const lookup = provider.contextWindow(model).catch((cause: unknown) => {
		windows.delete(model);
		log.warn('Model context window lookup failed', { model, provider: provider.id }, cause);
		return null;
	});
	windows.set(model, lookup);
	return lookup;
}

export function forgetContextWindows(providerId: string): void {
	contextWindows.delete(providerId);
}

export async function resolveModelConfig(
	provider: Provider,
	model: string
): Promise<ApiModelConfig> {
	const [detected, saved] = await Promise.all([
		detectContextWindow(provider, model),
		ModelConfigsRepository.find(provider.id, model)
	]);
	const maxContextTokens = detected ?? DEFAULT_CONTEXT_TOKENS;
	const settings = saved ?? DEFAULT_MODEL_SETTINGS;

	return {
		providerId: provider.id,
		model,
		contextTokens: clampContextTokens(settings.contextTokens, maxContextTokens),
		maxTokens: settings.maxTokens,
		temperature: settings.temperature,
		topK: settings.topK,
		maxContextTokens,
		maxDetected: detected !== null
	};
}

export async function saveModelConfig(
	provider: Provider,
	model: string,
	settings: ModelSettings
): Promise<ApiModelConfig> {
	const config = await resolveModelConfig(provider, model);
	const clamped: ModelSettings = {
		contextTokens: clampContextTokens(settings.contextTokens, config.maxContextTokens),
		maxTokens: Math.max(1, Math.floor(settings.maxTokens)),
		temperature: Math.min(TEMPERATURE_MAX, Math.max(0, settings.temperature)),
		topK: Math.max(1, Math.floor(settings.topK))
	};
	await ModelConfigsRepository.save(provider.id, model, clamped);
	return { ...config, ...clamped };
}

function clampContextTokens(value: number, max: number): number {
	return Math.min(max, Math.max(CONTEXT_TOKENS_MIN, Math.floor(value)));
}
