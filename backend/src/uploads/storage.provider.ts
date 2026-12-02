export const STORAGE_PROVIDER = Symbol('STORAGE_PROVIDER');

export interface PresignedUpload {
  url: string;
  /** Multipart form fields the client must send, in addition to the file as the LAST field "file". */
  fields: Record<string, string>;
}

/** Storage abstraction: swap S3 for another provider by implementing this interface. */
export interface StorageProvider {
  /** Browser/mobile-direct upload with size and content-type enforced by the storage service. */
  createUpload(key: string, contentType: string, maxBytes: number, expiresInSeconds: number): Promise<PresignedUpload>;
  head(key: string): Promise<{ size: number; contentType?: string } | null>;
  get(key: string, maxBytes: number): Promise<Buffer>;
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  copy(sourceKey: string, destKey: string): Promise<void>;
  delete(keys: string[]): Promise<void>;
  publicUrl(key: string): string;
  keyFromPublicUrl(url: string): string | null;
}
