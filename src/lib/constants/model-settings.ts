import type { ModelSettings } from '#lib/types';
import { DEFAULT_CONTEXT_TOKENS } from './context-limits';

export const TEMPERATURE_MAX = 2;

export const DEFAULT_MODEL_SETTINGS: Readonly<ModelSettings> = {
	contextTokens: DEFAULT_CONTEXT_TOKENS,
	maxTokens: 4096,
	temperature: 0.2,
	topK: 8
};
