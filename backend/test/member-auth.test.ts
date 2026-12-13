import type { INestApplication } from '@nestjs/common'
import { Test } from '@nestjs/testing'
import request from 'supertest'
import { AppModule } from '../src/app.module'
import { EXTERNAL_AUTH_PROVIDER } from '../src/auth/external-auth.provider'
import { configureApp } from '../src/shared/http/configure-app'

describe('Member identity boundary (isolated adapters)', () => {
  let app: INestApplication
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EXTERNAL_AUTH_PROVIDER)
      .useValue({ verify: async (token: string) => token === 'verified-member'
        ? { authProvider: 'SUPABASE', authSubject: 'ce6a7130-9389-4ed9-9e2f-a81785a27dd0' }
        : null })
      .compile()
    app = module.createNestApplication()
    configureApp(app)
    await app.init()
  })
  afterAll(async () => { await app?.close() })

  it('requires auth and never accepts an unverified identity', async () => {
    await request(app.getHttpServer()).get('/api/v1/auth/me').expect(401)
    await request(app.getHttpServer()).get('/api/v1/auth/me')
      .set('Authorization', 'Bearer invalid-member').expect(401)
  })

  it('keeps a stable registered actor across requests', async () => {
    const first = await request(app.getHttpServer()).get('/api/v1/auth/me')
      .set('Authorization', 'Bearer verified-member').expect(200)
    const second = await request(app.getHttpServer()).get('/api/v1/auth/me')
      .set('Authorization', 'Bearer verified-member').expect(200)
    expect(first.body.actor.type).toBe('REGISTERED')
    expect(second.body).toEqual(first.body)
  })

  it('keeps guest identity separate and does not expose a migration route', async () => {
    const guest = await request(app.getHttpServer()).post('/api/v1/auth/guest')
      .set('Idempotency-Key', 'member-boundary-guest').send({}).expect(201)
    const guestMe = await request(app.getHttpServer()).get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${guest.body.accessToken}`).expect(200)
    const memberMe = await request(app.getHttpServer()).get('/api/v1/auth/me')
      .set('Authorization', 'Bearer verified-member').expect(200)
    expect(guestMe.body.actor.type).toBe('GUEST')
    expect(guestMe.body.actor.id).not.toBe(memberMe.body.actor.id)
    await request(app.getHttpServer()).post('/api/v1/auth/guest-migration')
      .set('Authorization', 'Bearer verified-member')
      .set('Idempotency-Key', 'migration-disabled').send({}).expect(404)
  })
})
