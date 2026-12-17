import { and, eq } from 'drizzle-orm';
import { db } from '#lib/server/database/database';
import { modelConfigs } from '#lib/server/database/schema';
import type { ModelSettings } from '#lib/types';

export class ModelConfigsRepository {
	static find(providerId: string, model: string) {
		return db
			.select()
			.from(modelConfigs)
			.where(and(eq(modelConfigs.providerId, providerId), eq(modelConfigs.model, model)))
			.get();
	}

	static async save(providerId: string, model: string, settings: ModelSettings) {
		const values = { ...settings, updatedAt: new Date() };
		const [row] = await db
			.insert(modelConfigs)
			.values({ providerId, model, ...values })
			.onConflictDoUpdate({
				target: [modelConfigs.providerId, modelConfigs.model],
				set: values
			})
			.returning();
		return row;
	}

	static deleteForProvider(providerId: string) {
		return db.delete(modelConfigs).where(eq(modelConfigs.providerId, providerId));
	}
}
