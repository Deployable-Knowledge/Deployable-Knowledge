<script lang="ts">
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import type { AgentTraceItem } from '#lib/types';

	interface Props {
		item: AgentTraceItem;
	}

	let { item }: Props = $props();

	let open = $state(false);

	const failed = $derived(item.isError || item.status === 'error');
</script>

<div class="flex min-w-0 flex-col gap-1 text-xs">
	<button
		type="button"
		class="group flex h-5.5 max-w-full items-center gap-1.5 rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
		aria-expanded={open}
		onclick={() => (open = !open)}
	>
		<span class="flex min-w-0 items-baseline gap-1.5">
			<span class="shrink-0">{item.title}</span>
			{#if item.target}
				<span class="truncate font-mono text-[0.7rem]">{item.target}</span>
			{/if}
		</span>
		{#if item.status === 'running'}
			<LoaderCircle class="size-3 shrink-0 animate-spin text-primary" aria-hidden="true" />
		{:else if failed}
			<CircleAlert class="size-3 shrink-0 text-destructive" aria-hidden="true" />
			<span class="sr-only">Failed</span>
		{/if}
		<ChevronRight
			class={[
				'size-3 shrink-0 transition',
				open ? 'rotate-90' : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
			]}
			aria-hidden="true"
		/>
	</button>

	{#if open}
		<div class="dk-panel flex flex-col gap-1.5 rounded-md border p-1.5">
			{#if item.input}
				<pre
					class="m-0 max-h-60 overflow-y-auto rounded-sm bg-field px-2 py-1.5 font-mono text-[0.7rem] leading-relaxed break-words whitespace-pre-wrap text-foreground">{item.input}</pre>
			{/if}
			<pre
				class={[
					'm-0 max-h-90 overflow-y-auto px-1.5 py-0.5 font-mono text-[0.7rem] leading-relaxed break-words whitespace-pre-wrap',
					failed ? 'text-destructive' : 'text-muted-foreground'
				]}>{item.output || 'Waiting for output…'}</pre>
		</div>
	{/if}
</div>
