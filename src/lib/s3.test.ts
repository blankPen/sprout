import { afterEach, describe, expect, it, vi } from 'vitest';
import { EMPTY_SHA256, S3Error, deleteObject, getObject, listObjects, putObject, sha256Hex, signV4 } from './s3';
import type { S3Config } from './s3';

const COS: S3Config = {
  endpoint: 'https://cos.ap-guangzhou.myqcloud.com',
  region: 'ap-guangzhou',
  bucket: 'demo-1250000000',
  accessKeyId: 'AKIDEXAMPLE',
  secretAccessKey: 'secret-example',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SigV4 signing', () => {
  it('hashes payloads and the empty string correctly', async () => {
    expect(await sha256Hex('')).toBe(EMPTY_SHA256);
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('reproduces the public AWS S3 "GET Object" signature example', async () => {
    const result = await signV4({
      method: 'GET',
      host: 'examplebucket.s3.amazonaws.com',
      canonicalUri: '/test.txt',
      headers: {
        host: 'examplebucket.s3.amazonaws.com',
        range: 'bytes=0-9',
        'x-amz-content-sha256': EMPTY_SHA256,
        'x-amz-date': '20130524T000000Z',
      },
      payloadHash: EMPTY_SHA256,
      region: 'us-east-1',
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      amzDate: '20130524T000000Z',
    });
    expect(result.signature).toBe('f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
    expect(result.authorization).toContain('Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request');
    expect(result.authorization).toContain('SignedHeaders=host;range;x-amz-content-sha256;x-amz-date');
  });

  it('includes the session token when temporary credentials are used', async () => {
    const result = await signV4({
      method: 'GET',
      host: 'b.s3.amazonaws.com',
      canonicalUri: '/',
      headers: { host: 'b.s3.amazonaws.com', 'x-amz-date': '20270101T000000Z', 'x-amz-security-token': 'tok' },
      payloadHash: EMPTY_SHA256,
      region: 'us-east-1',
      accessKeyId: 'id',
      secretAccessKey: 'secret',
      amzDate: '20270101T000000Z',
    });
    expect(result.authorization).toContain('SignedHeaders=host;x-amz-date;x-amz-security-token');
  });
});

describe('CObject storage requests', () => {
  it('puts an object on a virtual-hosted COS URL with SigV4 headers', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response('', { status: 200 });
      }),
    );
    const now = new Date('2027-01-01T06:15:00.000Z');
    await putObject(COS, 'sprout-growth/devices/dev-a/latest.json', '{"ok":true}', 'application/json; charset=utf-8', now);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://demo-1250000000.cos.ap-guangzhou.myqcloud.com/sprout-growth/devices/dev-a/latest.json');
    expect(calls[0].init.method).toBe('PUT');
    expect(calls[0].init.body).toBe('{"ok":true}');
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.Authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE\/20270101\/ap-guangzhou\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/);
    expect(headers['x-amz-date']).toBe('20270101T061500Z');
    expect(headers['x-amz-content-sha256']).toMatch(/^[0-9a-f]{64}$/);
    expect(headers['content-type']).toBe('application/json; charset=utf-8');
    expect(headers['x-amz-content-sha256']).not.toBe(EMPTY_SHA256);
  });

  it('lists objects with a canonical, sorted query string', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
      <ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
        <Name>demo-1250000000</Name><Prefix>sprout-growth/devices/</Prefix><KeyCount>2</KeyCount><MaxKeys>1000</MaxKeys><IsTruncated>false</IsTruncated>
        <Contents><Key>sprout-growth/devices/dev-a/latest.json</Key><LastModified>2027-01-01T06:15:00.000Z</LastModified><Size>120</Size></Contents>
        <Contents><Key>sprout-growth/devices/dev-b/latest.json</Key><LastModified>2027-01-02T06:15:00.000Z</LastModified><Size>240</Size></Contents>
      </ListBucketResult>`;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(xml, { status: 200 });
      }),
    );
    const objects = await listObjects(COS, 'sprout-growth/devices/', new Date('2027-01-01T06:15:00.000Z'));
    expect(calls[0].url).toBe('https://demo-1250000000.cos.ap-guangzhou.myqcloud.com/?list-type=2&max-keys=1000&prefix=sprout-growth%2Fdevices%2F');
    expect(objects).toEqual([
      { key: 'sprout-growth/devices/dev-a/latest.json', size: 120, lastModified: '2027-01-01T06:15:00.000Z' },
      { key: 'sprout-growth/devices/dev-b/latest.json', size: 240, lastModified: '2027-01-02T06:15:00.000Z' },
    ]);
  });

  it('follows continuation tokens across pages', async () => {
    let page = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        page += 1;
        if (page === 1) {
          return new Response('<ListBucketResult><IsTruncated>true</IsTruncated><NextContinuationToken>tok+1</NextContinuationToken><Contents><Key>a/1.json</Key><Size>1</Size><LastModified>t1</LastModified></Contents></ListBucketResult>', { status: 200 });
        }
        return new Response('<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>a/2.json</Key><Size>2</Size><LastModified>t2</LastModified></Contents></ListBucketResult>', { status: 200 });
      }),
    );
    const objects = await listObjects(COS, 'a/', new Date('2027-01-01T00:00:00.000Z'));
    expect(objects.map((o) => o.key)).toEqual(['a/1.json', 'a/2.json']);
    expect(page).toBe(2);
  });

  it('returns null for a missing object and maps auth failures to friendly errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<Error><Code>NoSuchKey</Code><Message>missing</Message></Error>', { status: 404 })),
    );
    expect(await getObject(COS, 'nope.json', new Date('2027-01-01T00:00:00.000Z'))).toBeNull();

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<Error><Code>SignatureDoesNotMatch</Code><Message>bad</Message></Error>', { status: 403 })),
    );
    await expect(putObject(COS, 'a.json', '{}', undefined, new Date('2027-01-01T00:00:00.000Z'))).rejects.toMatchObject({
      code: 'SignatureDoesNotMatch',
      message: expect.stringContaining('SecretKey'),
    });

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<Error><Code>NoSuchBucket</Code></Error>', { status: 404 })),
    );
    const err = await deleteObject(COS, 'a.json', new Date('2027-01-01T00:00:00.000Z')).catch((e) => e);
    expect(err).toBeInstanceOf(S3Error);
    expect(err.message).toContain('存储桶');

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('Failed to fetch');
      }),
    );
    await expect(getObject(COS, 'a.json', new Date('2027-01-01T00:00:00.000Z'))).rejects.toMatchObject({
      code: 'NETWORK',
      message: expect.stringContaining('CORS'),
    });
  });

  it('supports path-style endpoints and rejects non-https endpoints', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls.push(url);
        return new Response('', { status: 200 });
      }),
    );
    await putObject({ ...COS, endpoint: 'https://s3.example.com', pathStyle: true }, 'folder/a.json', '{}', 'application/json', new Date('2027-01-01T00:00:00.000Z'));
    expect(calls[0]).toBe('https://s3.example.com/demo-1250000000/folder/a.json');
    await expect(putObject({ ...COS, endpoint: 'http://cos.ap-guangzhou.myqcloud.com' }, 'a.json', '{}')).rejects.toMatchObject({ code: 'INVALID_ENDPOINT' });
  });
});
