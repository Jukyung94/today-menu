export interface MealLog {
  id: string
  actorId: string
  recommendationResultId?: string
  foodId?: string
  customFoodName?: string
  food?: {
    id: string
    name: string
    category?: string
    imageUrl?: string
  }
  rating: number
  note?: string
  photoIds: string[]
  eatenAt: string
  createdAt: string
}
