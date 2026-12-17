import { toast } from 'svelte-sonner';
import { ModelConfigsService } from '#lib/services';
import type { ApiModelConfig, ApiModelConfigRequest, ModelSettings } from '#lib/types';

class ModelConfigStore {
	providerId = $state('');
	model = $state('');
	config = $state<ApiModelConfig | null>(null);
	loading = $state(false);
	error = $state<string | null>(null);
	private load = 0;
	private pendingSave: ApiModelConfigRequest | null = null;
	private saveTimer: ReturnType<typeof setTimeout> | null = null;

	async select(providerId: string, model: string): Promise<void> {
		if (this.providerId === providerId && this.model === model) return;

		this.flushSave();
		this.providerId = providerId;
		this.model = model;
		this.config = null;
		this.error = null;
		if (!providerId || !model) return;

		const load = ++this.load;
		this.loading = true;
		try {
			const config = await ModelConfigsService.get(providerId, model);
			if (load === this.load) this.config = config;
		} catch (error) {
			if (load === this.load) this.error = message(error);
		} finally {
			if (load === this.load) this.loading = false;
		}
	}

	update(settings: Partial<ModelSettings>): void {
		const current = this.config;
		if (!current) return;
		const changed = (Object.keys(settings) as (keyof ModelSettings)[]).some(
			(key) => settings[key] !== current[key]
		);
		if (!changed) return;

		const config = { ...current, ...settings };
		this.config = config;
		this.pendingSave = {
			providerId: config.providerId,
			model: config.model,
			contextTokens: config.contextTokens,
			maxTokens: config.maxTokens,
			temperature: config.temperature,
			topK: config.topK
		};
		if (this.saveTimer) clearTimeout(this.saveTimer);
		this.saveTimer = setTimeout(() => this.flushSave(), 600);
	}

	private flushSave(): void {
		if (this.saveTimer) clearTimeout(this.saveTimer);
		this.saveTimer = null;

		const value = this.pendingSave;
		this.pendingSave = null;
		if (value) ModelConfigsService.update(value).catch((error) => toast.error(message(error)));
	}
}

function message(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

export const modelConfigStore = new ModelConfigStore();
