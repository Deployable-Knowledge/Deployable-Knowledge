<script lang="ts">
	import { Spring, prefersReducedMotion } from 'svelte/motion';
	import * as Empty from '#lib/components/ui/empty';
	import { ScrollArea } from '#lib/components/ui/scroll-area';
	import { cn } from '#lib/components/ui/utils';
	import type { AgentTraceItem, SessionMessage } from '#lib/types';
	import ChatMessage from './ChatMessage.svelte';
	import ChatStreamingIndicator from './ChatStreamingIndicator.svelte';

	const PINNED_THRESHOLD_PX = 48;
	const SCROLL_TOLERANCE_PX = 1;
	const SCROLLBAR_HIDE_DELAY_MS = 700;

	interface Props {
		busy?: boolean;
		error?: string;
		messages: SessionMessage[];
		onSaveChunk: (chunkId: string) => Promise<void> | void;
		onSendToNotebook: (message: SessionMessage) => void;
		status?: string;
		streamedText?: string;
		trace?: AgentTraceItem[];
	}

	let {
		busy = false,
		error = '',
		messages,
		onSaveChunk,
		onSendToNotebook,
		status = 'Thinking…',
		streamedText = '',
		trace = []
	}: Props = $props();

	let viewport = $state<HTMLDivElement | null>(null);
	let content = $state<HTMLDivElement | null>(null);
	let pinned = $state(true);
	let scrollbarVisible = $state(false);
	let scrollbarHideTimer: ReturnType<typeof setTimeout> | undefined;
	const scrollPosition = new Spring(0, { damping: 1, precision: 0.5, stiffness: 0.12 });

	function maxScrollTop(element: HTMLDivElement): number {
		return Math.max(0, element.scrollHeight - element.clientHeight);
	}

	function revealScrollbar(): void {
		clearTimeout(scrollbarHideTimer);
		scrollbarVisible = true;
		scrollbarHideTimer = setTimeout(() => (scrollbarVisible = false), SCROLLBAR_HIDE_DELAY_MS);
	}

	function handleUserScroll(element: HTMLDivElement): void {
		const top = element.scrollTop;
		if (Math.abs(top - scrollPosition.current) <= SCROLL_TOLERANCE_PX) return;
		pinned = maxScrollTop(element) - top <= PINNED_THRESHOLD_PX;
		void scrollPosition.set(top, { instant: true });
		revealScrollbar();
	}

	$effect(() => {
		if (messages.at(-1)?.role === 'user') pinned = true;
	});

	$effect(() => {
		const element = viewport;
		if (!element || !content) return;

		const followBottom = () => {
			if (!pinned) return;
			void scrollPosition.set(maxScrollTop(element), { instant: prefersReducedMotion.current });
		};
		const onScroll = () => handleUserScroll(element);
		const observer = new ResizeObserver(followBottom);
		observer.observe(content);
		observer.observe(element);
		element.addEventListener('scroll', onScroll, { passive: true });
		pinned = true;
		void scrollPosition.set(maxScrollTop(element), { instant: true });

		return () => {
			observer.disconnect();
			element.removeEventListener('scroll', onScroll);
			clearTimeout(scrollbarHideTimer);
			void scrollPosition.set(scrollPosition.current, { instant: true });
		};
	});

	$effect(() => {
		const top = scrollPosition.current;
		if (viewport && pinned) viewport.scrollTop = top;
	});
</script>

<ScrollArea
	class="min-h-0 flex-1 rounded-xl"
	scrollbarYClasses={cn(
		'transition-opacity duration-200 hover:opacity-100',
		!scrollbarVisible && 'opacity-0'
	)}
	bind:viewportRef={viewport}
	aria-live="polite"
>
	<div bind:this={content} class="flex min-h-full flex-col gap-2 p-2">
		{#each messages as message (message.id)}
			<ChatMessage {message} {onSaveChunk} onSendToNotebook={() => onSendToNotebook(message)} />
		{:else}
			{#if !busy}
				<Empty.Root class="my-auto"
					><Empty.Header
						><Empty.Title>Start a conversation</Empty.Title><Empty.Description
							>Ask about selected documents or switch to notebook context.</Empty.Description
						></Empty.Header
					></Empty.Root
				>
			{/if}
		{/each}
		{#if busy}<ChatStreamingIndicator {error} {status} {streamedText} {trace} />{/if}
	</div>
</ScrollArea>
