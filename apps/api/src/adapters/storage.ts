import { randomUUID } from 'node:crypto'
import { config } from '../config.js'
import { IntegrationUnavailableError, type ObjectStorageProvider, type UploadTarget } from './types.js'

class MockObjectStorageProvider implements ObjectStorageProvider {
  name = 'mock'
  live = false

  async createUploadTarget(input: { organizationId: string; fileName: string; mimeType: string }): Promise<UploadTarget> {
    const safeName = input.fileName.replace(/[^a-zA-Z0-9._-]/g, '_')
    return {
      provider: 'mock',
      key: `${input.organizationId}/${randomUUID()}-${safeName}`,
      uploadUrl: null,
      publicUrl: null,
      mock: true,
    }
  }
}

class S3ObjectStorageProvider implements ObjectStorageProvider {
  name = 's3'
  live = true

  async createUploadTarget(): Promise<UploadTarget> {
    // SigV4 presigning is intentionally not hand-rolled. Add the official AWS
    // SDK before enabling this provider; the adapter contract is already used
    // by the campaign media endpoint.
    throw new IntegrationUnavailableError(
      'S3 upload targets require @aws-sdk/client-s3 and @aws-sdk/s3-request-presigner. The interface is ready; install and configure them before enabling OBJECT_STORAGE_PROVIDER=s3.',
    )
  }
}

export function getObjectStorageProvider(): ObjectStorageProvider {
  if (config.OBJECT_STORAGE_PROVIDER === 'mock') return new MockObjectStorageProvider()
  if (!config.OBJECT_STORAGE_BUCKET || !config.OBJECT_STORAGE_ACCESS_KEY || !config.OBJECT_STORAGE_SECRET_KEY) {
    throw new IntegrationUnavailableError('S3 object storage requires bucket and access credentials.')
  }
  return new S3ObjectStorageProvider()
}
