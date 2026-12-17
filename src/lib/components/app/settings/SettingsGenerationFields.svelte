<script lang="ts">
	import { Input } from '#lib/components/ui/input';
	import { Label } from '#lib/components/ui/label';
	import { TEMPERATURE_MAX } from '#lib/constants';
	import type { ModelSettings } from '#lib/types';

	interface Props {
		onChange: (settings: Partial<ModelSettings>) => void;
		settings: ModelSettings;
	}

	let { onChange, settings }: Props = $props();

	function numberValue(event: Event, fallback: number): number {
		const value =
			event.currentTarget instanceof HTMLInputElement
				? event.currentTarget.valueAsNumber
				: Number.NaN;
		return Number.isFinite(value) ? value : fallback;
	}
</script>

<section class="grid gap-3 @2xl:grid-cols-3">
	<div class="grid gap-2">
		<Label for="settings-max-tokens">Max output tokens</Label>
		<Input
			id="settings-max-tokens"
			type="number"
			min="1"
			value={settings.maxTokens}
			oninput={(event) =>
				onChange({
					maxTokens: Math.max(1, Math.floor(numberValue(event, settings.maxTokens)))
				})}
		/>
	</div>
	<div class="grid gap-2">
		<Label for="settings-temperature">Temperature</Label>
		<Input
			id="settings-temperature"
			type="number"
			min="0"
			max={TEMPERATURE_MAX}
			step="0.05"
			value={settings.temperature}
			oninput={(event) =>
				onChange({
					temperature: Math.min(
						TEMPERATURE_MAX,
						Math.max(0, numberValue(event, settings.temperature))
					)
				})}
		/>
	</div>
	<div class="grid gap-2">
		<Label for="settings-top-k">Sampling top K</Label>
		<Input
			id="settings-top-k"
			type="number"
			min="1"
			value={settings.topK}
			oninput={(event) =>
				onChange({ topK: Math.max(1, Math.floor(numberValue(event, settings.topK))) })}
		/>
	</div>
</section>
