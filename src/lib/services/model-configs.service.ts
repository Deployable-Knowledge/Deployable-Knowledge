import { API_MODEL_CONFIGS } from '#lib/constants';
import type { ApiModelConfig, ApiModelConfigRequest } from '#lib/types';
import { apiFetch, apiPatch } from '#lib/utils';

export class ModelConfigsService {
	static get(providerId: string, model: string) {
		return apiFetch<ApiModelConfig>(API_MODEL_CONFIGS.byModel(providerId, model));
	}

	static update(value: ApiModelConfigRequest) {
		return apiPatch<ApiModelConfig, ApiModelConfigRequest>(API_MODEL_CONFIGS.BASE, value);
	}
}
