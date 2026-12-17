<script lang="ts">
	import SlidersVertical from '@lucide/svelte/icons/sliders-vertical';
	import { untrack } from 'svelte';
	import { Label } from '#lib/components/ui/label';
	import { Skeleton } from '#lib/components/ui/skeleton';
	import { Slider } from '#lib/components/ui/slider';
	import {
		CONTEXT_TOKENS_MIN,
		DEFAULT_CONTEXT_TOKENS,
		LOCAL_MODEL_PROVIDER_ID
	} from '#lib/constants';
	import { modelConfigStore, settingsStore } from '#lib/stores';
	import SettingsFieldGroup from './SettingsFieldGroup.svelte';
	import SettingsGenerationFields from './SettingsGenerationFields.svelte';
	import SettingsModelSelect from './SettingsModelSelect.svelte';

	const CONTEXT_STEP = 1_024;

	const config = $derived(modelConfigStore.config);
	const sliderMax = $derived.by(() => {
		if (!config) return CONTEXT_TOKENS_MIN;
		const steps = Math.ceil((config.maxContextTokens - CONTEXT_TOKENS_MIN) / CONTEXT_STEP);
		return CONTEXT_TOKENS_MIN + steps * CONTEXT_STEP;
	});
	const sliderValue = $derived.by(() => {
		if (!config) return CONTEXT_TOKENS_MIN;
		return config.contextTokens === config.maxContextTokens ? sliderMax : config.contextTokens;
	});
	const valueText = $derived(config ? `${config.contextTokens.toLocaleString()} tokens` : '');
	const maxHint = $derived.by(() => {
		if (!config) return '';
		if (!config.maxDetected) {
			return `The provider doesn't report this model's maximum, so it is capped at ${shortTokens(DEFAULT_CONTEXT_TOKENS)}.`;
		}
		return `The model takes up to ${config.maxContextTokens.toLocaleString()} tokens.`;
	});
	const usageHint = $derived(
		config?.providerId === LOCAL_MODEL_PROVIDER_ID
			? 'The model loads with room for this many tokens, or fewer when memory runs short. More room needs more memory.'
			: 'Older tool results are trimmed to keep each request within this many tokens.'
	);

	function shortTokens(tokens: number): string {
		return `${Math.round(tokens / 1_024)}K`;
	}

	function updateContextTokens(value: number): void {
		if (!config) return;
		modelConfigStore.update({ contextTokens: Math.min(value, config.maxContextTokens) });
	}

	$effect(() => {
		const { provider, model } = settingsStore.config;
		untrack(() => void modelConfigStore.select(provider, model));
	});
</script>

<SettingsFieldGroup
	hint="Kept for each model and used by every profile that picks it."
	icon={SlidersVertical}
	title="Model settings"
>
	<div class="grid gap-6">
		<div class="flex flex-wrap items-center gap-3">
			<div class="grid min-w-0 flex-1 gap-1">
				<Label for="settings-model-config-model">Model</Label>
				<p class="m-0 text-xs text-muted-foreground">The model whose settings are shown below.</p>
			</div>
			<div class="w-full @2xl:w-80">
				<SettingsModelSelect
					id="settings-model-config-model"
					model={modelConfigStore.model}
					onSelect={(providerId, model) => void modelConfigStore.select(providerId, model)}
					providerId={modelConfigStore.providerId}
				/>
			</div>
		</div>

		{#if modelConfigStore.loading}
			<Skeleton class="h-20" />
		{:else if modelConfigStore.error}
			<p class="m-0 text-sm text-destructive" role="alert">{modelConfigStore.error}</p>
		{:else if config}
			<section class="grid gap-3">
				<div class="flex items-start justify-between gap-3">
					<div class="grid gap-1">
						<Label for="settings-context-tokens" id="settings-context-tokens-label">
							Context size
						</Label>
						<p class="m-0 text-xs text-muted-foreground">
							How much conversation, document text and tool results the model works with at once.
						</p>
					</div>
					<output class="shrink-0 text-sm font-medium tabular-nums" for="settings-context-tokens">
						{valueText}
					</output>
				</div>
				{#if config.maxContextTokens > CONTEXT_TOKENS_MIN}
					<Slider
						aria-describedby="settings-context-tokens-hint"
						aria-labelledby="settings-context-tokens-label"
						aria-valuetext={valueText}
						class="my-1"
						id="settings-context-tokens"
						max={sliderMax}
						min={CONTEXT_TOKENS_MIN}
						onValueChange={updateContextTokens}
						step={CONTEXT_STEP}
						value={sliderValue}
					/>
					<div aria-hidden="true" class="flex justify-between text-xs text-muted-foreground">
						<span>{shortTokens(CONTEXT_TOKENS_MIN)}</span>
						<span>{shortTokens(config.maxContextTokens)}</span>
					</div>
				{/if}
				<p class="m-0 text-xs text-muted-foreground" id="settings-context-tokens-hint">
					{maxHint}
					{usageHint}
				</p>
			</section>

			<section aria-labelledby="settings-generation-heading" class="grid gap-3">
				<div class="grid gap-1">
					<h4 class="m-0 text-sm leading-none font-medium" id="settings-generation-heading">
						Generation
					</h4>
					<p class="m-0 text-xs text-muted-foreground">
						How long and how varied this model's answers are.
					</p>
				</div>
				<SettingsGenerationFields
					onChange={(settings) => modelConfigStore.update(settings)}
					settings={config}
				/>
			</section>
		{:else}
			<p class="m-0 text-sm text-muted-foreground">
				Download a local model or add a provider above, then choose it here.
			</p>
		{/if}
	</div>
</SettingsFieldGroup>
