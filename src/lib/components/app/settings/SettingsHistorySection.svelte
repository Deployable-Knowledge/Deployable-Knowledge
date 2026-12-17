<script lang="ts">
	import { Label } from '#lib/components/ui/label';
	import { Slider } from '#lib/components/ui/slider';
	import { HISTORY_TURNS_MAX, HISTORY_TURNS_MIN } from '#lib/constants';
	import { settingsStore } from '#lib/stores';

	function updateHistoryTurns(historyTurns: number): void {
		if (historyTurns === settingsStore.config.historyTurns) return;
		settingsStore.updateConfig({ historyTurns });
	}
</script>

<section class="grid gap-3">
	<div class="flex items-center justify-between gap-3">
		<Label for="settings-history-turns" id="settings-history-turns-label">Turns kept</Label>
		<output class="text-sm font-medium tabular-nums" for="settings-history-turns">
			{settingsStore.config.historyTurns}
		</output>
	</div>
	<Slider
		aria-describedby="settings-history-turns-hint"
		aria-labelledby="settings-history-turns-label"
		class="my-1"
		id="settings-history-turns"
		max={HISTORY_TURNS_MAX}
		min={HISTORY_TURNS_MIN}
		onValueChange={updateHistoryTurns}
		step={1}
		value={settingsStore.config.historyTurns}
	/>
	<div aria-hidden="true" class="flex justify-between text-xs text-muted-foreground">
		<span>{HISTORY_TURNS_MIN}</span>
		<span>{HISTORY_TURNS_MAX}</span>
	</div>
	<p class="m-0 text-xs text-muted-foreground" id="settings-history-turns-hint">
		How many earlier questions and answers from the chat are sent with each new message. More turns
		help the model follow a long conversation but use more of its context window.
	</p>
</section>
