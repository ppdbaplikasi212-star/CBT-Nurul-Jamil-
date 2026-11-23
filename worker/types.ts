export interface D1LikeResult<T = Record<string, unknown>> {
  results: T[];
  success: boolean;
  meta?: Record<string, unknown>;
}

export interface D1LikeStatement {
  bind(...values: unknown[]): D1LikeStatement;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1LikeResult<T>>;
  run(): Promise<D1LikeResult>;
}

export interface D1LikeDatabase {
  prepare(query: string): D1LikeStatement;
  batch<T = Record<string, unknown>>(statements: D1LikeStatement[]): Promise<D1LikeResult<T>[]>;
  exec?(query: string): Promise<unknown>;
}

export interface R2LikeObject {
  arrayBuffer(): Promise<ArrayBuffer>;
  httpMetadata?: { contentType?: string };
}

export interface R2LikeBucket {
  put(
    key: string,
    value: ArrayBuffer | Uint8Array | string,
    options?: { httpMetadata?: { contentType?: string } }
  ): Promise<unknown>;
  get(key: string): Promise<R2LikeObject | null>;
}

export interface AssetsBinding {
  fetch(request: Request): Promise<Response>;
}

export interface WorkerEnv {
  DB: D1LikeDatabase;
  MEDIA_BUCKET?: R2LikeBucket;
  ASSETS?: AssetsBinding;
  GOOGLE_CLIENT_ID?: string;
  SUPER_ADMIN_EMAIL?: string;
  JWT_SECRET?: string;
  PROKTOR_LOCAL_PASSCODE?: string;
}
