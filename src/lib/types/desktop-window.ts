export type ZoomStep = 'in' | 'out' | 'reset';

export interface DesktopZoom {
	percent: number;
	canZoomIn: boolean;
	canZoomOut: boolean;
}

/** Exposed by `electron/preload.cjs`; absent outside the desktop app. */
export interface DesktopWindowBridge {
	close(): void;
	getZoom(): Promise<DesktopZoom>;
	isMaximized(): Promise<boolean>;
	minimize(): void;
	onMaximizedChange(listener: (maximized: boolean) => void): void;
	onZoomChange(listener: (zoom: DesktopZoom) => void): void;
	toggleMaximize(): void;
	zoom(step: ZoomStep): void;
}
