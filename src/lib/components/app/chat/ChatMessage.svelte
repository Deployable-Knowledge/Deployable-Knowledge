<script lang="ts">
	import SquareSlash from '@lucide/svelte/icons/square-slash';
	import { MarkdownContent } from '#lib/components/app/content';
	import { Badge } from '#lib/components/ui/badge';
	import type { SessionMessage } from '#lib/types';
	import { AgentTrace } from './ChatMessageContext';
	import { CitationReferences } from './ChatCitations';
	import ChatMessageToolbar from './ChatMessageToolbar.svelte';
	import { messageMetadata, messageSkill, messageTrace } from './chat-message';

	interface Props {
		message: SessionMessage;
		onSaveChunk: (chunkId: string) => Promise<void> | void;
		onSendToNotebook: () => void;
	}

	let { message, onSaveChunk, onSendToNotebook }: Props = $props();
	const metadata = $derived(messageMetadata(message));
	const trace = $derived(messageTrace(metadata.agent));
	const skill = $derived(messageSkill(message));
</script>

<article
	class={[
		'text-sm',
		message.role === 'user'
			? 'dk-panel max-w-[92%] self-end rounded-xl border bg-primary/10 p-3 text-right shadow-sm'
			: 'w-full self-start py-2 text-left'
	]}
>
	{#if message.role === 'assistant'}
		<AgentTrace {trace} />
		<MarkdownContent content={message.content} />
		<CitationReferences citations={metadata.citations ?? []} {onSaveChunk} />
		<ChatMessageToolbar
			agent={metadata.agent}
			content={message.content}
			{trace}
			{onSendToNotebook}
		/>
	{:else}
		{#if skill}
			<Badge class="mb-1.5 ml-auto flex">
				<SquareSlash aria-hidden="true" />
				<span class="sr-only">Skill</span>
				{skill.name}
			</Badge>
		{/if}
		<p class="m-0 whitespace-pre-wrap">{message.content}</p>
	{/if}
</article>
