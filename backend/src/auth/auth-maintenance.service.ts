import {
  Inject,
  Injectable,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common'
import { BackendConfigService, PersistenceAdapter } from '../database/backend-config.service'
import { AUTH_REPOSITORY, type AuthRepository } from './auth.repository'

const CLEANUP_INTERVAL_MS = 24 * 60 * 60 * 1000

@Injectable()
export class AuthMaintenanceService
  implements OnModuleInit, OnApplicationShutdown
{
  private cleanupTimer?: NodeJS.Timeout

  constructor(
    private readonly config: BackendConfigService,
    @Inject(AUTH_REPOSITORY) private readonly repository: AuthRepository,
  ) {}

  onModuleInit(): void {
    if (this.config.persistenceAdapter !== PersistenceAdapter.DATABASE) {
      return
    }
    this.cleanupTimer = setInterval(() => {
      void this.repository.cleanupExpiredTokens(new Date())
    }, CLEANUP_INTERVAL_MS)
    this.cleanupTimer.unref()
  }

  onApplicationShutdown(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer)
    }
  }
}
