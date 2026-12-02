import {
  CopyObjectCommand, CreateBucketCommand, DeleteObjectsCommand, GetObjectCommand, HeadBucketCommand,
  HeadObjectCommand, PutBucketPolicyCommand, PutObjectCommand, S3Client,
} from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { AppConfigService } from '../config/app-config.service';
import { PresignedUpload, StorageProvider } from './storage.provider';

/** Raw uploads live under `uploads/` (private). Processed images live under `media/` (public). */
@Injectable()
export class S3StorageProvider implements StorageProvider, OnModuleInit {
  private readonly logger = new Logger('Storage');
  private readonly s3: S3Client;
  private readonly signer: S3Client; // used only to generate client-facing presigned URLs
  private readonly bucket: string;
  private readonly publicBase: string;

  constructor(private readonly config: AppConfigService) {
    const base = {
      region: config.get('S3_REGION'),
      forcePathStyle: config.get('S3_FORCE_PATH_STYLE'),
      // No static keys configured -> the SDK's default chain (ECS task role, EC2 profile, ...)
      ...(config.get('S3_ACCESS_KEY_ID') && config.get('S3_SECRET_ACCESS_KEY') && { credentials: { accessKeyId: config.get('S3_ACCESS_KEY_ID')!, secretAccessKey: config.get('S3_SECRET_ACCESS_KEY')! } }),
      requestChecksumCalculation: 'WHEN_REQUIRED' as const,
      responseChecksumValidation: 'WHEN_REQUIRED' as const,
    };
    this.s3 = new S3Client({ ...base, endpoint: config.get('S3_ENDPOINT') });
    this.signer = new S3Client({ ...base, endpoint: config.get('S3_PRESIGN_ENDPOINT') ?? config.get('S3_ENDPOINT') });
    this.bucket = config.get('S3_BUCKET');
    this.publicBase = config.get('S3_PUBLIC_BASE_URL').replace(/\/+$/, '');
  }

  async onModuleInit(): Promise<void> {
    if (!this.config.get('S3_AUTO_CREATE_BUCKET')) return;
    try {
      await this.s3.send(new HeadBucketCommand({ Bucket: this.bucket }));
    } catch {
      await this.s3.send(new CreateBucketCommand({ Bucket: this.bucket }));
      this.logger.log(`Created bucket ${this.bucket}`);
    }
    // Dev convenience: processed media is publicly readable; raw uploads stay private.
    const policy = {
      Version: '2012-10-17',
      Statement: [{ Effect: 'Allow', Principal: '*', Action: ['s3:GetObject'], Resource: [`arn:aws:s3:::${this.bucket}/media/*`] }],
    };
    await this.s3.send(new PutBucketPolicyCommand({ Bucket: this.bucket, Policy: JSON.stringify(policy) }));
  }

  async createUpload(key: string, contentType: string, maxBytes: number, expiresInSeconds: number): Promise<PresignedUpload> {
    const { url, fields } = await createPresignedPost(this.signer, {
      Bucket: this.bucket,
      Key: key,
      Expires: expiresInSeconds,
      Fields: { 'Content-Type': contentType },
      Conditions: [['content-length-range', 1, maxBytes], ['eq', '$Content-Type', contentType]],
    });
    return { url, fields };
  }

  async head(key: string) {
    try {
      const r = await this.s3.send(new HeadObjectCommand({ Bucket: this.bucket, Key: key }));
      return { size: r.ContentLength ?? 0, contentType: r.ContentType };
    } catch (e: any) {
      if (e?.$metadata?.httpStatusCode === 404 || e?.name === 'NotFound') return null;
      throw e;
    }
  }

  async get(key: string, maxBytes: number): Promise<Buffer> {
    const r = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of r.Body as AsyncIterable<Buffer>) {
      total += chunk.length;
      if (total > maxBytes) throw new Error('Object exceeds size limit');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    await this.s3.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType, CacheControl: 'public, max-age=31536000, immutable' }));
  }

  async copy(sourceKey: string, destKey: string): Promise<void> {
    await this.s3.send(new CopyObjectCommand({ Bucket: this.bucket, Key: destKey, CopySource: `${this.bucket}/${sourceKey}` }));
  }

  async delete(keys: string[]): Promise<void> {
    if (!keys.length) return;
    const r = await this.s3.send(new DeleteObjectsCommand({ Bucket: this.bucket, Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true } }));
    if (r.Errors?.length) this.logger.warn({ errors: r.Errors }, 'Some objects could not be deleted');
  }

  publicUrl(key: string): string {
    return `${this.publicBase}/${key}`;
  }

  keyFromPublicUrl(url: string): string | null {
    return url.startsWith(`${this.publicBase}/`) ? url.slice(this.publicBase.length + 1) : null;
  }
}
