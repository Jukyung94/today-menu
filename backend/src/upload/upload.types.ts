export enum UploadStatus {
  READY = 'READY',
}

export interface UploadedFileRecord {
  id: string
  actorId: string
  originalFileName: string
  mimeType: string
  size: number
  storageProvider: string
  bucket: string
  objectKey: string
  checksumSha256: string
  status: UploadStatus
  createdAt: string
}
