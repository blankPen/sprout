/**
 * A small S3 client that works directly from the browser using AWS Signature
 * Version 4. Tested against the public AWS S3 SigV4 example and used with
 * Tencent Cloud COS (S3-compatible, virtual-hosted endpoints) or any other
 * S3-compatible service. No SDK, so the bundle stays small and the signing
 * rules are auditable in one place.
 */

export interface S3Config {
  /** Origin only, e.g. https://cos.ap-guangzhou.myqcloud.com */
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  /** Path-style addressing for older/self-hosted S3 services. COS requires virtual-hosted style. */
  pathStyle?: boolean;
}

export class S3Error extends Error {
  code: string;
  status: number;
  constructor(code: string, status: number, message: string) {
    super(message);
    this.name = 'S3Error';
    this.code = code;
    this.status = status;
  }
}

export const EMPTY_SHA256 = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

export function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

function toHex(buffer: ArrayBuffer): string {
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const encoder = new TextEncoder();

export async function sha256Hex(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === 'string' ? encoder.encode(data) : data;
  return toHex(await crypto.subtle.digest('SHA-256', bytes));
}

async function hmac(key: BufferSource, data: string): Promise<ArrayBuffer> {
  const cryptoKey = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(data));
}

/** `2027-01-01T06:15:00.000Z` → `20270101T061500Z` */
export function toAmzDate(date: Date): string {
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z').replace(/[-:]/g, '');
}

export interface SignInput {
  method: string;
  host: string;
  /** URI-encoded absolute path, e.g. `/sprout-growth/devices/abc/latest.json` */
  canonicalUri: string;
  /** Already-sorted, RFC3986-encoded query string (without `?`). */
  canonicalQuery?: string;
  /** Headers to sign. Names are case-insensitive. `host` must be included. */
  headers: Record<string, string>;
  payloadHash: string;
  region: string;
  service?: string;
  accessKeyId: string;
  secretAccessKey: string;
  amzDate: string;
}

/** Returns the Authorization header value plus the canonical request (handy for tests). */
export async function signV4(input: SignInput): Promise<{ authorization: string; canonicalRequest: string; stringToSign: string; signature: string }> {
  const service = input.service ?? 's3';
  const entries = Object.entries(input.headers)
    .map(([k, v]) => [k.toLowerCase(), v.trim().replace(/\s+/g, ' ')] as const)
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const canonicalHeaders = entries.map(([k, v]) => `${k}:${v}\n`).join('');
  const signedHeaders = entries.map(([k]) => k).join(';');
  const canonicalUri = input.canonicalUri || '/';
  const canonicalRequest = [
    input.method.toUpperCase(),
    canonicalUri,
    input.canonicalQuery ?? '',
    canonicalHeaders,
    signedHeaders,
    input.payloadHash,
  ].join('\n');

  const dateStamp = input.amzDate.slice(0, 8);
  const scope = `${dateStamp}/${input.region}/${service}/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', input.amzDate, scope, await sha256Hex(canonicalRequest)].join('\n');

  const kDate = await hmac(encoder.encode(`AWS4${input.secretAccessKey}`), dateStamp);
  const kRegion = await hmac(kDate, input.region);
  const kService = await hmac(kRegion, service);
  const kSigning = await hmac(kService, 'aws4_request');
  const signature = toHex(await hmac(kSigning, stringToSign));
  const authorization = `AWS4-HMAC-SHA256 Credential=${input.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  return { authorization, canonicalRequest, stringToSign, signature };
}

function resolveTarget(cfg: S3Config, key: string, query?: [string, string][]): { url: string; host: string; canonicalUri: string; canonicalQuery: string } {
  let endpoint: URL;
  try {
    endpoint = new URL(cfg.endpoint);
  } catch {
    throw new S3Error('INVALID_ENDPOINT', 0, '云端地址格式不对：需要是 https:// 开头的完整地址。');
  }
  if (endpoint.protocol !== 'https:' && endpoint.hostname !== '127.0.0.1' && endpoint.hostname !== 'localhost') {
    throw new S3Error('INVALID_ENDPOINT', 0, '云端地址需要使用 https://。');
  }
  const basePath = endpoint.pathname.replace(/\/+$/, '');
  const host = cfg.pathStyle ? endpoint.host : `${cfg.bucket}.${endpoint.host}`;
  const encodedKey = key
    .split('/')
    .filter((seg) => seg.length > 0)
    .map(encodeRfc3986)
    .join('/');
  let canonicalUri: string;
  if (cfg.pathStyle) {
    canonicalUri = encodedKey ? `${basePath}/${encodeRfc3986(cfg.bucket)}/${encodedKey}` : `${basePath}/${encodeRfc3986(cfg.bucket)}`;
  } else {
    canonicalUri = encodedKey ? `${basePath}/${encodedKey}` : `${basePath}/`;
  }
  const pairs = (query ?? []).map(([k, v]) => [encodeRfc3986(k), encodeRfc3986(v)] as const).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const canonicalQuery = pairs.map(([k, v]) => `${k}=${v}`).join('&');
  const url = `${endpoint.protocol}//${host}${canonicalUri}${canonicalQuery ? `?${canonicalQuery}` : ''}`;
  return { url, host, canonicalUri: canonicalUri || '/', canonicalQuery };
}

function decodeXml(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function extractXmlTag(xml: string, tag: string): string | undefined {
  const m = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(xml);
  return m ? decodeXml(m[1]) : undefined;
}

export function friendlyS3Error(status: number, code: string, cfg: Pick<S3Config, 'bucket' | 'region'>): string {
  switch (code) {
    case 'NoSuchBucket':
      return `找不到存储桶「${cfg.bucket}」：请检查存储桶名称（腾讯云 COS 需要带 APPID 后缀）和地域。`;
    case 'InvalidAccessKeyId':
      return '访问密钥无效：请检查 SecretId / Access Key 是否填对，以及密钥是否已启用。';
    case 'SignatureDoesNotMatch':
      return '签名校验没有通过：请检查 SecretKey、地域是否与存储桶所在地域一致，以及本机时间是否准确。';
    case 'AccessDenied':
      return '没有权限访问这个存储桶：请确认这组密钥拥有该存储桶的读取、写入、列举和删除权限。';
    case 'AuthorizationHeaderMalformed':
    case 'PermanentRedirect':
    case 'WrongRegion':
      return '地域或存储桶地址不匹配：请检查地域（Region）和存储桶名称是否对应。';
    case 'RequestTimeTooSkewed':
      return '本机时间与云端相差太大，请校准设备时间后再试。';
    case 'NETWORK':
      return '连不上云端存储：请检查网络、地址和存储桶名称，并确认存储桶已配置允许当前网址访问的跨域规则（CORS）。';
    default:
      return `云端返回错误（${status}${code ? ` ${code}` : ''}），请稍后再试。`;
  }
}

interface RequestOptions {
  body?: string;
  contentType?: string;
  query?: [string, string][];
  now?: Date;
  /** Return null instead of throwing when the object does not exist. */
  allowNotFound?: boolean;
}

async function s3Fetch(cfg: S3Config, method: 'GET' | 'PUT' | 'DELETE' | 'HEAD', key: string, options: RequestOptions = {}): Promise<Response | null> {
  const target = resolveTarget(cfg, key, options.query);
  const now = options.now ?? new Date();
  const amzDate = toAmzDate(now);
  const payload = options.body ?? '';
  const payloadHash = payload ? await sha256Hex(payload) : EMPTY_SHA256;
  const headers: Record<string, string> = {
    host: target.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (options.contentType) headers['content-type'] = options.contentType;
  if (cfg.sessionToken) headers['x-amz-security-token'] = cfg.sessionToken;
  const signed = await signV4({
    method,
    host: target.host,
    canonicalUri: target.canonicalUri,
    canonicalQuery: target.canonicalQuery,
    headers,
    payloadHash,
    region: cfg.region,
    accessKeyId: cfg.accessKeyId,
    secretAccessKey: cfg.secretAccessKey,
    amzDate,
  });
  const fetchHeaders: Record<string, string> = {
    Authorization: signed.authorization,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (options.contentType) fetchHeaders['content-type'] = options.contentType;
  if (cfg.sessionToken) fetchHeaders['x-amz-security-token'] = cfg.sessionToken;

  let res: Response;
  try {
    res = await fetch(target.url, {
      method,
      headers: fetchHeaders,
      body: method === 'PUT' ? payload : undefined,
      cache: 'no-store',
      credentials: 'omit',
      mode: 'cors',
    });
  } catch {
    throw new S3Error('NETWORK', 0, friendlyS3Error(0, 'NETWORK', cfg));
  }
  if (res.ok) return res;
  let code = '';
  try {
    const text = await res.text();
    code = extractXmlTag(text, 'Code') ?? '';
  } catch {
    /* body may be unreadable on opaque errors */
  }
  // Only a genuinely missing object counts as "not found"; a missing bucket (also 404) must surface.
  if (options.allowNotFound && (code === 'NoSuchKey' || (res.status === 404 && code === ''))) return null;
  throw new S3Error(code || `HTTP_${res.status}`, res.status, friendlyS3Error(res.status, code, cfg));
}

export async function putObject(cfg: S3Config, key: string, body: string, contentType = 'application/json; charset=utf-8', now?: Date): Promise<void> {
  await s3Fetch(cfg, 'PUT', key, { body, contentType, now });
}

export async function getObject(cfg: S3Config, key: string, now?: Date): Promise<string | null> {
  const res = await s3Fetch(cfg, 'GET', key, { now, allowNotFound: true });
  if (!res) return null;
  return res.text();
}

export async function deleteObject(cfg: S3Config, key: string, now?: Date): Promise<void> {
  const res = await s3Fetch(cfg, 'DELETE', key, { now, allowNotFound: true });
  void res;
}

export interface ListedObject {
  key: string;
  size: number;
  lastModified: string;
}

/** ListObjectsV2 across all pages (up to a sane cap). */
export async function listObjects(cfg: S3Config, prefix: string, now?: Date, maxKeys = 1000): Promise<ListedObject[]> {
  const out: ListedObject[] = [];
  let token: string | undefined;
  for (let page = 0; page < 20; page++) {
    const query: [string, string][] = [
      ['list-type', '2'],
      ['max-keys', String(maxKeys)],
      ['prefix', prefix],
    ];
    if (token) query.push(['continuation-token', token]);
    const res = await s3Fetch(cfg, 'GET', '', { query, now });
    if (!res) break;
    const xml = await res.text();
    if (!/<ListBucketResult[\s>]/.test(xml)) {
      throw new S3Error('BAD_XML', res.status, '云端返回了无法解析的列表数据。');
    }
    const blocks = xml.match(/<Contents>[\s\S]*?<\/Contents>/g) ?? [];
    for (const block of blocks) {
      const key = extractXmlTag(block, 'Key') ?? '';
      if (!key) continue;
      const size = Number(extractXmlTag(block, 'Size') ?? '0') || 0;
      const lastModified = extractXmlTag(block, 'LastModified') ?? '';
      out.push({ key, size, lastModified });
    }
    const truncated = (extractXmlTag(xml, 'IsTruncated') ?? '').toLowerCase() === 'true';
    token = extractXmlTag(xml, 'NextContinuationToken');
    if (!truncated || !token) break;
  }
  return out;
}
