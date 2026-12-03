<script lang="ts">
	import type { AgentTraceItem } from '#lib/types';
	import AgentTraceLine from './AgentTraceLine.svelte';

	interface Props {
		trace: AgentTraceItem[];
	}

	let { trace }: Props = $props();
</script>

{#if trace.length}
	<div class="mb-1 flex flex-col gap-0.5">
		{#each trace as item (`${item.kind}-${item.id}`)}
			<AgentTraceLine {item} />
		{/each}
	</div>
{/if}
