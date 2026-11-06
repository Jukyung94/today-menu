import { Global, Module } from '@nestjs/common'
import { BackendConfigService } from './backend-config.service'
import { PrismaService } from './prisma.service'

@Global()
@Module({
  providers: [BackendConfigService, PrismaService],
  exports: [BackendConfigService, PrismaService],
})
export class DatabaseModule {}
