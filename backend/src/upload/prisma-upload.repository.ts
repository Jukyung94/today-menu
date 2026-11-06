import { Injectable } from '@nestjs/common'
import { PrismaService } from '../database/prisma.service'
import { UploadStatus as PrismaUploadStatus } from '../generated/prisma/enums'
import type { UploadRepository } from './upload.repository'
import { UploadStatus, type UploadedFileRecord } from './upload.types'

@Injectable()
export class PrismaUploadRepository implements UploadRepository {
  constructor(private readonly prisma: PrismaService) {}

  async save(upload: UploadedFileRecord): Promise<void> {
    await this.prisma.client.uploadedFile.create({
      data: {
        id: upload.id,
        actorId: upload.actorId,
        storageProvider: upload.storageProvider,
        bucket: upload.bucket,
        objectKey: upload.objectKey,
        originalName: upload.originalFileName,
        contentType: upload.mimeType,
        byteSize: BigInt(upload.size),
        checksumSha256: upload.checksumSha256,
        status: PrismaUploadStatus.READY,
        createdAt: new Date(upload.createdAt),
        readyAt: new Date(upload.createdAt),
      },
    })
  }

  async findById(uploadId: string): Promise<UploadedFileRecord | null> {
    const upload = await this.prisma.client.uploadedFile.findUnique({
      where: { id: uploadId },
    })
    if (!upload) {
      return null
    }
    return {
      id: upload.id,
      actorId: upload.actorId,
      originalFileName: upload.originalName ?? '',
      mimeType: upload.contentType,
      size: Number(upload.byteSize),
      storageProvider: upload.storageProvider,
      bucket: upload.bucket,
      objectKey: upload.objectKey,
      checksumSha256: upload.checksumSha256 ?? '',
      status: upload.status as UploadStatus,
      createdAt: upload.createdAt.toISOString(),
    }
  }
}
