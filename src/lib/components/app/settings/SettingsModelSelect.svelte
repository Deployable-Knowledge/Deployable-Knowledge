<script lang="ts">
	import * as Select from '#lib/components/ui/select';
	import { modelDisplayName } from '#lib/constants';
	import { settingsStore } from '#lib/stores';

	interface Props {
		id: string;
		model: string;
		onSelect: (providerId: string, model: string) => void;
		providerId: string;
	}

	let { id, model, onSelect, providerId }: Props = $props();

	const providerName = $derived(
		settingsStore.providerModelGroups.find((provider) => provider.id === providerId)?.name
	);

	function selectValue(value: string): void {
		const separator = value.indexOf('::');
		if (separator < 0) return;
		onSelect(value.slice(0, separator), value.slice(separator + 2));
	}
</script>

<Select.Root onValueChange={selectValue} type="single" value={`${providerId}::${model}`}>
	<Select.Trigger class="w-full" {id}>
		{#if model}
			<span class="flex min-w-0 flex-1 items-baseline gap-2">
				<span class="truncate">{modelDisplayName(providerId, model)}</span>
				{#if providerName}
					<span class="ml-auto truncate text-xs text-muted-foreground">{providerName}</span>
				{/if}
			</span>
		{:else}
			<span class="truncate">Select a model</span>
		{/if}
	</Select.Trigger>
	<Select.Content>
		{#each settingsStore.providerModelGroups as provider (provider.id)}
			<Select.Group>
				<Select.GroupHeading>{provider.name}</Select.GroupHeading>
				{#each provider.models as option (option)}
					<Select.Item
						label={modelDisplayName(provider.id, option)}
						value={`${provider.id}::${option}`}
					/>
				{/each}
			</Select.Group>
		{/each}
	</Select.Content>
</Select.Root>
