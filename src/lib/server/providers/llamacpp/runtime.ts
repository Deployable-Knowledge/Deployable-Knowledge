import { mkdir, readdir, unlink } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

import type {
	Llama,
	LlamaChat,
	LlamaContext,
	LlamaContextSequence,
	LlamaModel,
	LlamaOptions,
	ModelDownloader
} from 'node-llama-cpp';

import type { DownloadableModel, LocalModel } from '#lib/constants/local-models';
import type { LlamaGpuMode } from '#lib/types';
import { createLogger } from '#lib/server/logging';

export type SupportedGpuType = Exclude<LlamaGpuMode, 'auto' | 'cpu'>;

// The installers leave out the CUDA binaries (see electron-builder.yml), so development skips
// CUDA too and behaves like the shipped app.
export const AUTO_GPU: LlamaOptions['gpu'] = { type: 'auto', exclude: ['cuda'] };

const MODELS_DIR = resolve(process.cwd(), 'models');
const log = createLogger('models');

const MODEL_FILE_PATTERN = /^[\w][\w.-]*\.gguf$/i;

type LlamaModuleState = {
	nlc?: Promise<typeof import('node-llama-cpp')>;
	llamaInstance?: { gpu: LlamaGpuMode; promise: Promise<Llama> };
	gpuTypes?: Promise<SupportedGpuType[]>;
	runtime: Runtime | null;
	opQueue: Promise<unknown>;
	activeDownload: { fileName: string; downloader: ModelDownloader | null } | null;
};

const state = ((
	globalThis as typeof globalThis & { deployableKnowledgeLlamaState?: LlamaModuleState }
).deployableKnowledgeLlamaState ??= {
	runtime: null,
	opQueue: Promise.resolve(),
	activeDownload: null
});

const loadNlc = () => (state.nlc ??= import('node-llama-cpp'));

async function createLlama(gpu: LlamaGpuMode): Promise<Llama> {
	const mod = await loadNlc();
	if (gpu === 'auto') return mod.getLlama({ gpu: AUTO_GPU });
	if (gpu === 'cpu') return mod.getLlama({ gpu: false });
	try {
		return await mod.getLlama({ gpu });
	} catch (error) {
		log.warn('GPU backend failed to initialize; falling back to CPU', { gpu }, error);
		return mod.getLlama({ gpu: false });
	}
}

async function disposeLlamaInstance(): Promise<void> {
	const previous = state.llamaInstance;
	state.llamaInstance = undefined;
	await previous?.promise.then((llama) => llama.dispose()).catch(() => undefined);
}

async function getLlamaFor(gpu: LlamaGpuMode): Promise<Llama> {
	if (state.llamaInstance?.gpu === gpu) return state.llamaInstance.promise;

	await disposeLlamaInstance();

	const entry = { gpu, promise: createLlama(gpu) };
	entry.promise.catch(() => {
		if (state.llamaInstance === entry) state.llamaInstance = undefined;
	});
	state.llamaInstance = entry;
	return entry.promise;
}

export function getSupportedGpuTypes(): Promise<SupportedGpuType[]> {
	return (state.gpuTypes ??= loadNlc()
		.then((mod) => mod.getLlamaGpuTypes('supported'))
		.then((types) => types.filter((type): type is SupportedGpuType => type === 'vulkan'))
		.catch(() => []));
}

export async function listLocalModelFiles(): Promise<string[]> {
	if (!existsSync(MODELS_DIR)) return [];

	const entries = await readdir(MODELS_DIR, { withFileTypes: true });

	return entries
		.filter((entry) => entry.isFile() && MODEL_FILE_PATTERN.test(entry.name))
		.map((entry) => entry.name)
		.sort();
}

export function resolveLocalModelPath(fileName: string): string {
	if (!MODEL_FILE_PATTERN.test(fileName)) throw new Error(`Invalid model file name: ${fileName}`);
	return join(MODELS_DIR, fileName);
}

export async function readTrainContextSize(modelPath: string): Promise<number | null> {
	const { readGgufFileInfo } = await loadNlc();
	const info = await readGgufFileInfo(modelPath, { readTensorInfo: false });
	return info.architectureMetadata.context_length ?? null;
}

export const getActiveDownloadFile = (): string | null => state.activeDownload?.fileName ?? null;

export async function createGgufDownloader(
	model: Pick<DownloadableModel, 'repo' | 'fileName'>,
	dirPath: string,
	onProgress: (loaded: number, total: number) => void
): Promise<ModelDownloader> {
	await mkdir(dirPath, { recursive: true });

	const { createModelDownloader } = await loadNlc();
	return createModelDownloader({
		modelUri: `hf:${model.repo}/${model.fileName}`,
		dirPath,
		fileName: model.fileName,
		skipExisting: true,
		deleteTempFileOnCancel: false,
		onProgress: ({ totalSize, downloadedSize }) => onProgress(downloadedSize, totalSize)
	});
}

export async function downloadLocalModel(
	model: LocalModel,
	onProgress: (loaded: number, total: number) => void
): Promise<void> {
	if (state.activeDownload) {
		throw new Error(`A model download is already in progress (${state.activeDownload.fileName}).`);
	}

	state.activeDownload = { fileName: model.fileName, downloader: null };

	try {
		const downloader = await createGgufDownloader(model, MODELS_DIR, onProgress);
		state.activeDownload.downloader = downloader;
		await downloader.download();
	} finally {
		state.activeDownload = null;
	}
}

export function cancelActiveDownload(): void {
	void state.activeDownload?.downloader?.cancel({ deleteTempFile: false });
}

type Runtime = {
	model: LlamaModel;
	context: LlamaContext;
	chat: LlamaChat;
	thinking: boolean;
	modelPath: string;
	gpu: LlamaGpuMode;
	contextTokens: number;
};

type ChatSettings = {
	gpu: LlamaGpuMode;
	contextTokens: number;
	thinking: boolean;
	signal?: AbortSignal;
};

function withLock<T>(fn: () => Promise<T>): Promise<T> {
	const run = state.opQueue.then(fn, fn);
	state.opQueue = run.catch(() => undefined);
	return run;
}

async function disposeRuntimeUnlocked(): Promise<void> {
	if (!state.runtime) return;

	const { model, context } = state.runtime;
	state.runtime = null;

	await context.dispose();
	await model.dispose();
}

async function getChat(modelPath: string, settings: ChatSettings): Promise<LlamaChat> {
	const { thinking } = settings;
	const runtime = await getRuntime(modelPath, settings);
	if (runtime.thinking !== thinking) {
		const sequence = runtime.chat.sequence;
		runtime.chat.dispose();
		runtime.chat = await createChat(runtime.model, sequence, thinking);
		runtime.thinking = thinking;
	}
	return runtime.chat;
}

async function createChat(
	model: LlamaModel,
	sequence: LlamaContextSequence,
	thinking: boolean
): Promise<LlamaChat> {
	const { Gemma4ChatWrapper, LlamaChat, resolveChatWrapper } = await loadNlc();
	const { Gemma4TemplateChatWrapper } = await import('./gemma4-chat-wrapper');
	const resolved = resolveChatWrapper(model);
	return new LlamaChat({
		contextSequence: sequence,
		chatWrapper:
			resolved instanceof Gemma4ChatWrapper
				? new Gemma4TemplateChatWrapper({ reasoning: thinking })
				: resolved,
		autoDisposeSequence: false
	});
}

async function getRuntime(
	modelPath: string,
	{ gpu, contextTokens, thinking }: ChatSettings
): Promise<Runtime> {
	const current = state.runtime;
	if (
		current?.modelPath === modelPath &&
		current.gpu === gpu &&
		current.contextTokens === contextTokens
	) {
		return current;
	}

	await disposeRuntimeUnlocked();

	const llama = await getLlamaFor(gpu);
	const model = await llama.loadModel({ modelPath });
	const context = await model.createContext({ contextSize: { max: contextTokens } });
	log.info('Chat model loaded', {
		backend: llama.gpu || 'cpu',
		contextTokens: context.contextSize,
		model: basename(modelPath),
		trainContextTokens: model.trainContextSize
	});
	const chat = await createChat(model, context.getSequence(), thinking);

	state.runtime = { model, context, chat, thinking, modelPath, gpu, contextTokens };

	return state.runtime;
}

export function withChat<T>(
	modelPath: string,
	settings: ChatSettings,
	run: (chat: LlamaChat) => Promise<T>
): Promise<T> {
	return withRuntime(settings, async () => run(await getChat(modelPath, settings)));
}

export function withIsolatedChat<T>(
	modelPath: string,
	settings: ChatSettings,
	run: (chat: LlamaChat) => Promise<T>
): Promise<T> {
	return withRuntime(settings, async () => {
		const { model } = await getRuntime(modelPath, settings);
		const context = await model.createContext({ contextSize: { max: settings.contextTokens } });
		try {
			return await run(await createChat(model, context.getSequence(), settings.thinking));
		} finally {
			await context.dispose();
		}
	});
}

function withRuntime<T>({ signal }: ChatSettings, run: () => Promise<T>): Promise<T> {
	return withLock(async () => {
		signal?.throwIfAborted();
		try {
			return await run();
		} catch (error) {
			if (!signal?.aborted) await resetRuntimeUnlocked();
			throw error;
		}
	});
}

async function resetRuntimeUnlocked(): Promise<void> {
	log.warn('Resetting the runtime after a failed generation');
	await disposeRuntimeUnlocked().catch((error: unknown) => {
		log.warn('Runtime failed to dispose', {}, error);
	});
	await disposeLlamaInstance();
}

export function deleteLocalModel(fileName: string): Promise<void> {
	const path = resolveLocalModelPath(fileName);

	return withLock(async () => {
		if (state.runtime?.modelPath === path) await disposeRuntimeUnlocked();
		if (existsSync(path)) await unlink(path);
	});
}
