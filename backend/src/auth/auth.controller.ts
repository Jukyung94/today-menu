import { Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common'
import { Public } from '../shared/http/public.decorator'
import { CurrentActor } from '../shared/http/current-actor.decorator'
import type { AuthenticatedActor } from './auth.types'
import { AuthService } from './auth.service'

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post('guest')
  @HttpCode(HttpStatus.CREATED)
  createGuest() {
    return this.authService.createGuest()
  }

  @Get('me')
  me(@CurrentActor() actor: AuthenticatedActor) {
    return { actor: { id: actor.actorId, type: actor.actorType } }
  }
}
