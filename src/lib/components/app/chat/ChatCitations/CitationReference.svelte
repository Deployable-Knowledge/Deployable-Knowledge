<script lang="ts">
	import AudioLines from '@lucide/svelte/icons/audio-lines';
	import BookmarkPlus from '@lucide/svelte/icons/bookmark-plus';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import FileText from '@lucide/svelte/icons/file-text';
	import Video from '@lucide/svelte/icons/video';
	import { ActionIcon } from '#lib/components/app/actions';
	import { buttonVariants } from '#lib/components/ui/button';
	import * as Tooltip from '#lib/components/ui/tooltip';
	import { cn } from '#lib/components/ui/utils';
	import { documentViewerHref } from '#lib/constants';
	import type { DocumentSource } from '#lib/types';

	const ACTION_CLASS = 'size-7 cursor-pointer text-muted-foreground hover:text-foreground';
	const TRANSCRIPT_ICONS: Partial<Record<DocumentSource['sourceType'], typeof FileText>> = {
		AUDIO: AudioLines,
		YOUTUBE: Video
	};

	interface Props {
		citation: DocumentSource;
		onSaveChunk: (chunkId: string) => Promise<void> | void;
	}

	let { citation, onSaveChunk }: Props = $props();

	const href = $derived(documentViewerHref(citation.sourceType, citation.documentId, citation));
	const TypeIcon = $derived(TRANSCRIPT_ICONS[citation.sourceType] ?? FileText);
</script>

<li
	class="flex w-full min-w-0 items-center gap-2 overflow-hidden rounded px-1 py-0.5 hover:bg-muted hover:text-foreground"
>
	<div class="flex min-w-0 flex-1 items-center gap-1">
		<TypeIcon class="size-3.5 shrink-0" aria-hidden="true" />
		<span class="truncate">
			<strong class="text-foreground">{citation.title}</strong>
			{citation.description}
		</span>
	</div>
	<div class="flex shrink-0 items-center gap-0.5">
		<Tooltip.Root>
			<Tooltip.Trigger>
				{#snippet child({ props })}
					<a
						{...props}
						class={cn(buttonVariants({ variant: 'ghost', size: 'icon-sm' }), ACTION_CLASS)}
						{href}
						rel="external noopener noreferrer"
						target="_blank"
						aria-label="Open source"
					>
						<ExternalLink class="size-4" />
					</a>
				{/snippet}
			</Tooltip.Trigger>
			<Tooltip.Content>Open source</Tooltip.Content>
		</Tooltip.Root>
		<ActionIcon
			variant="ghost"
			size="icon-sm"
			class={ACTION_CLASS}
			label="Save chunk"
			onclick={() => onSaveChunk(citation.chunkId)}
		>
			<BookmarkPlus class="size-4" />
		</ActionIcon>
	</div>
</li>
