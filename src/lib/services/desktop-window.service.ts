import type { DesktopWindowBridge, DesktopZoom, ZoomStep } from '#lib/types';

export class DesktopWindowService {
	static get available(): boolean {
		return window.desktopWindow !== undefined;
	}

	static close(): void {
		bridge().close();
	}

	static isMaximized(): Promise<boolean> {
		return bridge().isMaximized();
	}

	static minimize(): void {
		bridge().minimize();
	}

	static onMaximizedChange(listener: (maximized: boolean) => void): void {
		bridge().onMaximizedChange(listener);
	}

	static getZoom(): Promise<DesktopZoom> {
		return bridge().getZoom();
	}

	static onZoomChange(listener: (zoom: DesktopZoom) => void): void {
		bridge().onZoomChange(listener);
	}

	static toggleMaximize(): void {
		bridge().toggleMaximize();
	}

	static zoom(step: ZoomStep): void {
		bridge().zoom(step);
	}
}

function bridge(): DesktopWindowBridge {
	if (!window.desktopWindow)
		throw new Error('Window controls are only available in the desktop app.');
	return window.desktopWindow;
}
