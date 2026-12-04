<script lang="ts">
	import type { DocumentSource } from '#lib/types';
	import CitationReference from './CitationReference.svelte';

	interface Props {
		citations: readonly DocumentSource[];
		onSaveChunk: (chunkId: string) => Promise<void> | void;
	}

	let { citations, onSaveChunk }: Props = $props();
</script>

{#if citations.length}
	<section class="mt-2 grid min-w-0 gap-1.5" aria-label="References">
		<h3 class="m-0 text-xs font-semibold text-foreground">References</h3>
		<ul class="grid min-w-0 gap-1 text-xs text-muted-foreground">
			{#each citations as citation (citation.chunkId)}
				<CitationReference {citation} {onSaveChunk} />
			{/each}
		</ul>
	</section>
{/if}
