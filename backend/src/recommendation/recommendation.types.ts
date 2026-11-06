export enum RecommendationMode {
  GUIDED = 'GUIDED',
  PERSONALIZED_RANDOM = 'PERSONALIZED_RANDOM',
}

export interface RecommendationContext {
  contextVersion: number
  category?: string
  mealForm?: string
  tastes?: string[]
  situation?: string
  budgetMax?: number
  constraints?:
    | string[]
    | {
        excludedFeatures?: string[]
      }
  location?:
    | string
    | {
        latitude: number
        longitude: number
      }
  attributes?: Record<string, unknown>
}

export interface Food {
  id: string
  name: string
  category: string
  mealForm: string
  tastes: string[]
  situations: string[]
  attributes: string[]
  estimatedPrice?: number
  imageUrl?: string
}

export interface RecommendationResult {
  id: string
  actorId: string
  sessionId: string
  foodId: string
  rank: number
  reason: string
  matchedTags: Array<{ key: string; label: string }>
  matchScore: number
  estimatedPrice?: number
  contextSnapshot: RecommendationContext
  foodSnapshot: Food
  scoreBreakdown: {
    rulesetVersion: string
    rules: Array<{
      key: string
      rawScore: number
      weight: number
      contribution: number
    }>
    excludedBy: string[]
  }
  rulesetVersion: string
  createdAt: string
}

export interface RecommendationItem {
  resultId: string
  rank: number
  food: {
    id: string
    name: string
    category: string
    imageUrl?: string
  }
  reason: string
  matchedTags: Array<{ key: string; label: string }>
  estimatedPrice?: number
  matchScore: number
}

export interface RecommendationPlan {
  items: RecommendationItem[]
  records: RecommendationResult[]
}
