export enum ActorType {
  GUEST = 'GUEST',
  REGISTERED = 'REGISTERED',
}

export interface AuthenticatedActor {
  actorId: string
  actorType: ActorType
}

export interface AccessTokenRecord extends AuthenticatedActor {
  accessTokenHash: string
  expiresAt: string
}

export interface ExternalIdentity {
  authProvider: 'SUPABASE'
  authSubject: string
}
