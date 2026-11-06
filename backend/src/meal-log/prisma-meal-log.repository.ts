import { Injectable } from '@nestjs/common'
import { PrismaService } from '../database/prisma.service'
import { MealLogSource } from '../generated/prisma/enums'
import { UploadStatus } from '../generated/prisma/enums'
import type { MealLogRepository } from './meal-log.repository'
import type { MealLog } from './meal-log.types'

@Injectable()
export class PrismaMealLogRepository implements MealLogRepository {
  constructor(private readonly prisma: PrismaService) {}

  async save(mealLog: MealLog): Promise<void> {
    await this.prisma.withTransaction(async () => {
      const transaction = this.prisma.client
      if (mealLog.photoIds.length > 0) {
        const ownedReadyPhotos = await transaction.uploadedFile.count({
          where: {
            id: { in: mealLog.photoIds },
            actorId: mealLog.actorId,
            status: UploadStatus.READY,
          },
        })
        if (ownedReadyPhotos !== new Set(mealLog.photoIds).size) {
          throw new Error('INVALID_MEAL_LOG_PHOTO')
        }
      }

      await transaction.mealLog.create({
        data: {
        id: mealLog.id,
        actorId: mealLog.actorId,
        recommendationResultId: mealLog.recommendationResultId,
        foodId: mealLog.foodId,
        customFoodName: mealLog.customFoodName,
        source: mealLog.recommendationResultId
          ? MealLogSource.RECOMMENDATION
          : MealLogSource.MANUAL,
        rating: mealLog.rating,
        note: mealLog.note,
        eatenAt: new Date(mealLog.eatenAt),
        createdAt: new Date(mealLog.createdAt),
        ...(mealLog.photoIds.length === 0
          ? {}
          : {
              photos: {
                create: mealLog.photoIds.map((uploadedFileId, sortOrder) => ({
                  uploadedFileId,
                  sortOrder,
                })),
              },
            }),
        },
      })
    })
  }

  async listByActor(actorId: string): Promise<MealLog[]> {
    const mealLogs = await this.prisma.client.mealLog.findMany({
      where: { actorId },
      include: {
        food: true,
        recommendationResult: {
          include: { food: true },
        },
        photos: {
          orderBy: { sortOrder: 'asc' },
          select: { uploadedFileId: true },
        },
      },
      orderBy: { eatenAt: 'desc' },
    })
    return mealLogs.map((mealLog) => {
      const food = mealLog.food ?? mealLog.recommendationResult?.food
      return {
        id: mealLog.id,
        actorId: mealLog.actorId,
        ...(mealLog.recommendationResultId
          ? { recommendationResultId: mealLog.recommendationResultId }
          : {}),
        ...(mealLog.foodId ? { foodId: mealLog.foodId } : {}),
        ...(mealLog.customFoodName
          ? { customFoodName: mealLog.customFoodName }
          : {}),
        ...(food
          ? {
              food: {
                id: food.id,
                name: food.name,
                category: food.category,
                ...(food.imageUrl ? { imageUrl: food.imageUrl } : {}),
              },
            }
          : {}),
        rating: mealLog.rating,
        ...(mealLog.note ? { note: mealLog.note } : {}),
        photoIds: mealLog.photos.map((photo) => photo.uploadedFileId),
        eatenAt: mealLog.eatenAt.toISOString(),
        createdAt: mealLog.createdAt.toISOString(),
      }
    })
  }
}
