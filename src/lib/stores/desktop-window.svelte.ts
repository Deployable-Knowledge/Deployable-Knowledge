import { browser } from '$app/env';
import { DesktopWindowService } from '#lib/services';
import type { DesktopZoom } from '#lib/types';

class DesktopWindowStore {
	private initialized = false;
	available = $state(false);
	maximized = $state(false);
	zoom = $state<DesktopZoom>({ percent: 100, canZoomIn: true, canZoomOut: true });

	async init(): Promise<void> {
		if (!browser || this.initialized || !DesktopWindowService.available) return;
		this.initialized = true;
		this.available = true;

		DesktopWindowService.onMaximizedChange(this.setMaximized);
		DesktopWindowService.onZoomChange(this.setZoom);
		const [maximized, zoom] = await Promise.all([
			DesktopWindowService.isMaximized(),
			DesktopWindowService.getZoom()
		]);
		this.setMaximized(maximized);
		this.setZoom(zoom);
	}

	private setMaximized = (maximized: boolean): void => {
		if (maximized === this.maximized) return;
		this.maximized = maximized;
	};

	private setZoom = (zoom: DesktopZoom): void => {
		if (zoom.percent === this.zoom.percent) return;
		this.zoom = zoom;
	};
}

export const desktopWindowStore = new DesktopWindowStore();
