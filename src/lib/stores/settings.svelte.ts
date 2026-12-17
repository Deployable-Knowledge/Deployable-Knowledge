import { toast } from 'svelte-sonner';
import {
	DEFAULT_ASSISTANT_CONFIG,
	REASONING_PRESETS,
	reasoningEffortForBudget,
	type ReasoningEffort
} from '#lib/constants';
import { RetrievalMode } from '#lib/enums';
import {
	ProfilesService,
	PromptTemplatesService,
	ProvidersService,
	ToolsService
} from '#lib/services';
import type {
	AssistantConfig,
	AssistantProfile,
	AssistantProfileCreateValues,
	AssistantProfileValues,
	ApiAgentTool,
	ApiCustomProviderCreateRequest,
	ApiCustomProviderRequest,
	ApiPromptTemplateRequest,
	ApiProviderModelGroup,
	PromptTemplate
} from '#lib/types';

class SettingsStore {
	private initialized = false;
	private _config = $state<AssistantConfig>({ ...DEFAULT_ASSISTANT_CONFIG });
	profiles = $state<AssistantProfile[]>([]);
	promptTemplates = $state<PromptTemplate[]>([]);
	providerModelGroups = $state<ApiProviderModelGroup[]>([]);
	availableTools = $state<ApiAgentTool[]>([]);
	activeProfileId = $state<string | null>(null);
	loading = $state(false);
	ready = $state(false);
	error = $state<string | null>(null);
	lastQuery = $state('');
	private autosaveTimer: ReturnType<typeof setTimeout> | null = null;

	get config(): AssistantConfig {
		return this._config;
	}

	get activeProfile(): AssistantProfile | null {
		return this.profiles.find(({ id }) => id === this.activeProfileId) ?? null;
	}

	get reasoningEffort(): ReasoningEffort {
		return reasoningEffortForBudget(this._config.reasoningBudget);
	}

	setReasoningEffort(effort: ReasoningEffort): void {
		const reasoningBudget = REASONING_PRESETS[effort].budget;
		if (this._config.reasoningBudget === reasoningBudget) return;
		this.updateConfig({ reasoningBudget });
	}

	updateConfig(values: Partial<AssistantConfig>): void {
		this._config = { ...this._config, ...values };
		this.queueAutosave();
	}

	private queueAutosave(): void {
		if (!this.initialized || !this.activeProfileId) return;
		this.clearAutosave();
		this.autosaveTimer = setTimeout(() => {
			this.autosaveTimer = null;
			this.autosaveActive().catch((error) => toast.error(message(error)));
		}, 600);
	}

	private async autosaveActive(): Promise<void> {
		if (!this.activeProfileId) return;
		const profile = await ProfilesService.updateActive(this.profileValues());
		const index = this.profiles.findIndex(({ id }) => id === profile.id);
		if (index >= 0) this.profiles[index] = profile;
	}

	private clearAutosave(): void {
		if (this.autosaveTimer) {
			clearTimeout(this.autosaveTimer);
			this.autosaveTimer = null;
		}
	}

	async init(): Promise<void> {
		if (this.initialized || this.loading) return;
		this.loading = true;
		this.ready = false;
		this.error = null;
		try {
			await this.loadTools();
			await this.loadActiveProfile();
			await Promise.all([this.loadProfiles(), this.loadPromptTemplates(), this.loadProviders()]);
			this.initialized = true;
		} catch (error) {
			this.error = message(error);
		} finally {
			this.loading = false;
			this.ready = true;
		}
	}

	async loadActiveProfile(): Promise<void> {
		const profile = await ProfilesService.getActive();
		this.applyProfile(profile);
	}

	async loadProfiles(): Promise<void> {
		const result = await ProfilesService.list();
		this.profiles = result.profiles;
		this.activeProfileId = result.activeProfileId;
	}

	async activateProfile(id: string): Promise<void> {
		const result = await ProfilesService.activate(id);
		this.activeProfileId = result.activeProfileId;
		this.applyProfile(result.profile);
	}

	async createProfile(name: string): Promise<void> {
		const values: AssistantProfileCreateValues = { name, ...this.profileValues() };
		const profile = await ProfilesService.create(values);
		await this.loadProfiles();
		await this.activateProfile(profile.id);
	}

	async saveActive(): Promise<void> {
		this.clearAutosave();
		if (!this.activeProfileId) return;
		const profile = await ProfilesService.updateActive(this.profileValues());
		this.applyProfile(profile);
	}

	async deleteProfile(id: string): Promise<void> {
		const wasActive = this.activeProfileId === id;
		await ProfilesService.delete(id);
		await this.loadProfiles();
		if (wasActive) {
			this.activeProfileId = null;
			const next = this.profiles[0];
			if (next) await this.activateProfile(next.id);
		}
	}

	async loadPromptTemplates(): Promise<void> {
		this.promptTemplates = await PromptTemplatesService.list();
		if (
			this._config.promptTemplateId &&
			!this.promptTemplates.some(({ id }) => id === this._config.promptTemplateId)
		) {
			this.updateConfig({ promptTemplateId: null });
		}
	}

	async savePromptTemplate(id: string | undefined, value: ApiPromptTemplateRequest): Promise<void> {
		const template = id
			? await PromptTemplatesService.update(id, value)
			: await PromptTemplatesService.create(value);
		await this.loadPromptTemplates();
		this.updateConfig({ promptTemplateId: template.id });
		await this.saveActive();
	}

	async deletePromptTemplate(id: string): Promise<void> {
		await PromptTemplatesService.delete(id);
		if (this._config.promptTemplateId === id) this.updateConfig({ promptTemplateId: null });
		await this.loadPromptTemplates();
		await this.saveActive();
	}

	async loadTools(): Promise<void> {
		this.availableTools = await ToolsService.list();
		this.updateConfig({ enabledTools: this.knownToolIds(this._config.enabledTools) });
	}

	private knownToolIds(value: unknown): string[] {
		if (!Array.isArray(value)) {
			return this.availableTools
				.filter(({ defaultEnabled }) => defaultEnabled !== false)
				.map(({ id }) => id);
		}
		return this.availableTools.map(({ id }) => id).filter((id) => value.includes(id));
	}

	async loadProviders(): Promise<void> {
		const providers = await ProvidersService.list();
		this.providerModelGroups = providers.map((provider) => {
			const known = this.providerModelGroups.find(({ id }) => id === provider.id);
			return {
				...provider,
				models: known?.models ?? [],
				failure: known?.failure ?? null,
				loading: !known
			};
		});
		await Promise.all(providers.map(({ id }) => this.loadModels(id)));
		this.keepModelSelectable();
	}

	private async loadModels(providerId: string): Promise<void> {
		let models: string[] = [];
		let failure: string | null = null;
		try {
			models = await ProvidersService.listModels(providerId);
		} catch (error) {
			failure = message(error);
		}
		const group = this.providerModelGroups.find(({ id }) => id === providerId);
		if (group) Object.assign(group, { models, failure, loading: false });
	}

	private keepModelSelectable(): void {
		const { provider, model } = this._config;
		const selected = this.providerModelGroups.find(({ id }) => id === provider);
		if (selected && model && (selected.custom || selected.models.includes(model))) return;
		const first = this.providerModelGroups.find(({ models }) => models.length);
		if (first) this.updateConfig({ provider: first.id, model: first.models[0] });
	}

	async addProvider(value: ApiCustomProviderCreateRequest): Promise<void> {
		await ProvidersService.create(value);
		await this.loadProviders();
	}

	async updateProvider(id: string, value: ApiCustomProviderRequest): Promise<void> {
		await ProvidersService.update(id, value);
		await this.loadProviders();
	}

	async removeProvider(id: string): Promise<void> {
		await ProvidersService.delete(id);
		await this.loadProviders();
	}

	private applyProfile(profile: AssistantProfile | null): void {
		this.clearAutosave();
		this.activeProfileId = profile?.id ?? null;
		if (!profile) return;
		this._config = {
			provider: profile.provider,
			model: profile.model,
			maxTokens: profile.maxTokens,
			temperature: profile.temperature,
			topK: profile.topK,
			reasoningBudget: REASONING_PRESETS[reasoningEffortForBudget(profile.reasoningBudget)].budget,
			retrievalMode: profile.retrievalMode as RetrievalMode,
			ragTopK: profile.ragTopK,
			agentMaxTurns: profile.agentMaxTurns,
			historyTurns: profile.historyTurns,
			gpuMode: profile.gpuMode ?? 'auto',
			promptTemplateId: profile.promptTemplateId,
			persona: profile.persona ?? '',
			enabledTools: this.knownToolIds(profile.enabledTools)
		};
	}

	private profileValues(): AssistantProfileValues {
		return {
			...this._config,
			retrievalMode: this._config.retrievalMode,
			persona: this._config.persona
		};
	}
}

function message(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

export const settingsStore = new SettingsStore();
