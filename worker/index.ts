/**
 * Sprout sync Worker. Serves the static PWA through the Assets binding and a
 * small zero-knowledge JSON API under /api/*. Every payload column is an
 * opaque ciphertext produced on the user's devices; the Worker only routes,
 * authenticates devices, orders versions and enforces quotas.
 *
 * Free-tier friendly: one D1 database, no Durable Objects, no KV.
 */

interface D1Result<T = unknown> {
  results?: T[];
  success: boolean;
  meta?: { changes?: number; last_row_id?: number };
}

interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  first<T = Record<string, unknown>>(column?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<D1Result<T>>;
  run(): Promise<D1Result>;
}

interface D1Database {
  prepare(sql: string): D1Statement;
  batch<T = unknown>(statements: D1Statement[]): Promise<D1Result<T>[]>;
}

interface Env {
  DB: D1Database;
  ASSETS?: unknown;
}

const API = '/api/v1';
const MAX_CIPHERTEXT_BYTES = 64 * 1024;
const MAX_BATCH = 50;
const MAX_ITEMS_PER_FAMILY = 20000;
const MAX_BYTES_PER_FAMILY = 50 * 1024 * 1024;
const HISTORY_PER_ITEM = 20;
const HISTORY_RETENTION_MS = 90 * 24 * 3600 * 1000;
const CLOCK_SKEW_MS = 5 * 60 * 1000;
const INVITE_TTL_MS = 24 * 3600 * 1000;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const B64URL_RE = /^[A-Za-z0-9_-]+$/;
const KINDS = new Set(['baby', 'record', 'family']);

class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    },
  });
}

function fail(status: number, code: string, message: string): Response {
  return json({ ok: false, error: { code, message } }, status);
}

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function randomToken(bytes = 32): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return b64url(buf);
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function b64Bytes(value: string): number {
  const pad = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  return (value.length * 3) / 4 - pad;
}

function isInt(v: unknown, min: number, max: number): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;
}

function parseId(v: unknown, name: string): string {
  if (typeof v !== 'string' || !ID_RE.test(v)) throw new ApiError(400, 'BAD_REQUEST', `${name} 无效`);
  return v;
}

function parseKey(v: unknown, name: string): string {
  if (typeof v !== 'string' || v.length < 40 || v.length > 200 || !B64_RE.test(v)) {
    throw new ApiError(400, 'BAD_REQUEST', `${name} 无效`);
  }
  return v;
}

function parseCipher(v: unknown, name: string): string {
  if (typeof v !== 'string' || v.length > Math.ceil((MAX_CIPHERTEXT_BYTES * 4) / 3) + 4 || !B64_RE.test(v)) {
    throw new ApiError(400, 'BAD_REQUEST', `${name} 无效`);
  }
  return v;
}

interface DeviceRow {
  id: string;
  family_id: string;
  member_id: string;
  pubkey: string;
  status: string;
  role: string;
}

async function authenticate(req: Request, env: Env): Promise<DeviceRow> {
  const header = req.headers.get('authorization') ?? '';
  const m = /^Bearer\s+([A-Za-z0-9_-]{20,120})$/.exec(header);
  if (!m) throw new ApiError(401, 'UNAUTHORIZED', '缺少设备凭证');
  const hash = await sha256Hex(m[1]);
  const row = await env.DB.prepare(
    `SELECT d.id, d.family_id, d.member_id, d.pubkey, d.status, m.role AS role
       FROM devices d JOIN members m ON m.id = d.member_id
      WHERE d.token_hash = ?`,
  )
    .bind(hash)
    .first<DeviceRow>();
  if (!row) throw new ApiError(401, 'UNAUTHORIZED', '这台设备的家庭凭证已失效（家庭可能已解散，或设备已被移除），请让家人重新邀请你');
  if (row.status !== 'active') throw new ApiError(401, 'DEVICE_REVOKED', '这台设备已被移出家庭');
  return row;
}

async function limit(env: Env, bucket: string, windowMs: number, max: number, now: number): Promise<void> {
  const windowStart = Math.floor(now / windowMs) * windowMs;
  await env.DB.prepare(
    `INSERT INTO rate_limits (bucket, window_start, count) VALUES (?, ?, 1)
     ON CONFLICT(bucket, window_start) DO UPDATE SET count = count + 1`,
  )
    .bind(bucket, windowStart)
    .run();
  const row = await env.DB.prepare('SELECT count FROM rate_limits WHERE bucket = ? AND window_start = ?')
    .bind(bucket, windowStart)
    .first<{ count: number }>();
  if ((row?.count ?? 0) > max) throw new ApiError(429, 'RATE_LIMITED', '操作太频繁了，请稍后再试');
}

async function readJson(req: Request): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.length > 2 * 1024 * 1024) throw new ApiError(413, 'TOO_LARGE', '请求内容太大');
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new ApiError(400, 'BAD_REQUEST', '请求格式不正确');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ApiError(400, 'BAD_REQUEST', '请求格式不正确');
  return body as Record<string, unknown>;
}

interface ItemRow {
  id: string;
  kind: string;
  seq: number;
  rev: number;
  client_updated_at: number;
  device_id: string;
  epoch: number;
  iv: string;
  ciphertext: string;
  deleted: number;
}

function itemWire(r: ItemRow) {
  return {
    id: r.id,
    kind: r.kind,
    seq: r.seq,
    rev: r.rev,
    clientUpdatedAt: r.client_updated_at,
    deviceId: r.device_id,
    epoch: r.epoch,
    iv: r.iv,
    ciphertext: r.ciphertext,
    deleted: r.deleted === 1,
  };
}

const ITEM_COLS = 'id, kind, seq, rev, client_updated_at, device_id, epoch, iv, ciphertext, deleted';

/* ---------- handlers ---------- */

async function createFamily(req: Request, env: Env, now: number): Promise<Response> {
  const ip = req.headers.get('cf-connecting-ip') ?? 'unknown';
  await limit(env, `family:${ip}`, 3600 * 1000, 10, now);
  const body = await readJson(req);
  const familyId = parseId(body.familyId, 'familyId');
  const memberId = parseId(body.memberId, 'memberId');
  const deviceId = parseId(body.deviceId, 'deviceId');
  const pubkey = parseKey(body.pubkey, 'pubkey');
  const nameIv = parseCipher(body.nameIv ?? '', 'nameIv');
  const nameCipher = parseCipher(body.nameCipher ?? '', 'nameCipher');
  const env0 = (body.envelope ?? {}) as Record<string, unknown>;
  const envIv = parseCipher(env0.iv, 'envelope.iv');
  const wrapped = parseCipher(env0.wrappedKey, 'envelope.wrappedKey');

  const existing = await env.DB.prepare('SELECT id FROM families WHERE id = ?').bind(familyId).first();
  if (existing) throw new ApiError(409, 'FAMILY_EXISTS', '这个家庭已经存在');

  const token = randomToken();
  const hash = await sha256Hex(token);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO families (id, seq, key_epoch, bytes_used, items_count, created_at) VALUES (?, 0, 1, 0, 0, ?)').bind(familyId, now),
    env.DB.prepare("INSERT INTO members (id, family_id, role, status, created_at) VALUES (?, ?, 'owner', 'active', ?)").bind(memberId, familyId, now),
    env.DB
      .prepare('INSERT INTO devices (id, family_id, member_id, pubkey, token_hash, name_iv, name_cipher, status, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(deviceId, familyId, memberId, pubkey, hash, nameIv, nameCipher, 'active', now, now),
    env.DB.prepare('INSERT INTO key_envelopes (family_id, device_id, epoch, iv, wrapped_key, sender_pubkey, created_at) VALUES (?, ?, 1, ?, ?, ?, ?)').bind(familyId, deviceId, envIv, wrapped, pubkey, now),
  ]);
  return json({ ok: true, token, familyId, memberId, deviceId, role: 'owner', keyEpoch: 1, seq: 0 });
}

async function createInvite(req: Request, env: Env, me: DeviceRow, now: number): Promise<Response> {
  await limit(env, `invite:${me.id}`, 3600 * 1000, 30, now);
  const body = await readJson(req);
  let memberId: string | null = null;
  let role = 'parent';
  if (body.memberId !== undefined && body.memberId !== null && body.memberId !== '') {
    memberId = parseId(body.memberId, 'memberId');
    if (memberId !== me.member_id && me.role !== 'owner') throw new ApiError(403, 'FORBIDDEN', '只有家庭创建者可以邀请成员的新设备');
    const member = await env.DB.prepare('SELECT id, role FROM members WHERE id = ? AND family_id = ?').bind(memberId, me.family_id).first<{ id: string; role: string }>();
    if (!member) throw new ApiError(404, 'NOT_FOUND', '没有找到这个成员');
    role = member.role;
  } else if (me.role === 'owner' && body.role === 'owner') {
    role = 'owner';
  }
  const code = randomToken(24);
  const hash = await sha256Hex(code);
  const id = randomToken(12);
  const expiresAt = now + INVITE_TTL_MS;
  await env.DB.prepare(
    'INSERT INTO invites (id, token_hash, family_id, member_id, role, created_by_device, expires_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(id, hash, me.family_id, memberId, role, me.id, expiresAt, now)
    .run();
  return json({ ok: true, code, expiresAt, familyId: me.family_id });
}

interface InviteRow {
  id: string;
  family_id: string;
  member_id: string | null;
  role: string;
  expires_at: number;
  used_at: number | null;
}

async function redeemInvite(req: Request, env: Env, now: number): Promise<Response> {
  const ip = req.headers.get('cf-connecting-ip') ?? 'unknown';
  await limit(env, `redeem:${ip}`, 3600 * 1000, 30, now);
  const body = await readJson(req);
  if (typeof body.code !== 'string' || !B64URL_RE.test(body.code) || body.code.length < 16 || body.code.length > 80) {
    throw new ApiError(400, 'BAD_INVITE', '邀请码无效');
  }
  const deviceId = parseId(body.deviceId, 'deviceId');
  const pubkey = parseKey(body.pubkey, 'pubkey');
  const nameIv = parseCipher(body.nameIv ?? '', 'nameIv');
  const nameCipher = parseCipher(body.nameCipher ?? '', 'nameCipher');
  const hash = await sha256Hex(body.code);
  const invite = await env.DB.prepare('SELECT id, family_id, member_id, role, expires_at, used_at FROM invites WHERE token_hash = ?').bind(hash).first<InviteRow>();
  if (!invite) throw new ApiError(404, 'BAD_INVITE', '邀请码不存在或链接不完整');
  if (invite.used_at !== null) throw new ApiError(410, 'INVITE_USED', '这个邀请链接已经被用过了，请让家人重新生成一个');
  if (invite.expires_at < now) throw new ApiError(410, 'INVITE_EXPIRED', '邀请链接已过期，请让家人重新生成一个');

  const family = await env.DB.prepare('SELECT id, seq, key_epoch FROM families WHERE id = ?').bind(invite.family_id).first<{ id: string; seq: number; key_epoch: number }>();
  if (!family) throw new ApiError(404, 'BAD_INVITE', '邀请码对应的家庭不存在');

  // Claim the invite atomically: only one redemption can win.
  const claim = await env.DB.prepare('UPDATE invites SET used_at = ? WHERE id = ? AND used_at IS NULL').bind(now, invite.id).run();
  if ((claim.meta?.changes ?? 0) !== 1) throw new ApiError(410, 'INVITE_USED', '这个邀请链接已经被用过了，请让家人重新生成一个');

  let memberId = invite.member_id;
  if (!memberId) {
    memberId = randomToken(12);
    await env.DB.prepare('INSERT INTO members (id, family_id, role, status, created_at) VALUES (?, ?, ?, ?, ?)').bind(memberId, family.id, invite.role, 'active', now).run();
  }
  const token = randomToken();
  const tokenHash = await sha256Hex(token);
  await env.DB.prepare(
    'INSERT INTO devices (id, family_id, member_id, pubkey, token_hash, name_iv, name_cipher, status, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(deviceId, family.id, memberId, pubkey, tokenHash, nameIv, nameCipher, 'active', now, now)
    .run();
  return json({ ok: true, token, familyId: family.id, memberId, deviceId, role: invite.role, keyEpoch: family.key_epoch, seq: family.seq });
}

async function getFamily(env: Env, me: DeviceRow): Promise<Response> {
  const [family, members, devices] = await Promise.all([
    env.DB.prepare('SELECT id, seq, key_epoch, created_at FROM families WHERE id = ?').bind(me.family_id).first<{ id: string; seq: number; key_epoch: number; created_at: number }>(),
    env.DB.prepare('SELECT id, role, status, created_at FROM members WHERE family_id = ? ORDER BY created_at ASC').bind(me.family_id).all<{ id: string; role: string; status: string; created_at: number }>(),
    env.DB
      .prepare('SELECT id, member_id, pubkey, name_iv, name_cipher, status, created_at, last_seen_at, revoked_at FROM devices WHERE family_id = ? ORDER BY created_at ASC')
      .bind(me.family_id)
      .all<{ id: string; member_id: string; pubkey: string; name_iv: string; name_cipher: string; status: string; created_at: number; last_seen_at: number | null; revoked_at: number | null }>(),
  ]);
  if (!family) throw new ApiError(404, 'NOT_FOUND', '家庭不存在');
  return json({
    ok: true,
    family: { id: family.id, seq: family.seq, keyEpoch: family.key_epoch, createdAt: family.created_at },
    me: { deviceId: me.id, memberId: me.member_id, role: me.role },
    members: (members.results ?? []).map((m) => ({ id: m.id, role: m.role, status: m.status, createdAt: m.created_at })),
    devices: (devices.results ?? []).map((d) => ({
      id: d.id,
      memberId: d.member_id,
      pubkey: d.pubkey,
      nameIv: d.name_iv,
      nameCipher: d.name_cipher,
      status: d.status,
      createdAt: d.created_at,
      lastSeenAt: d.last_seen_at,
      revokedAt: d.revoked_at,
    })),
  });
}

async function putEnvelopes(req: Request, env: Env, me: DeviceRow, now: number): Promise<Response> {
  const body = await readJson(req);
  const list = body.envelopes;
  if (!Array.isArray(list) || list.length === 0 || list.length > 100) throw new ApiError(400, 'BAD_REQUEST', 'envelopes 无效');
  const family = await env.DB.prepare('SELECT key_epoch FROM families WHERE id = ?').bind(me.family_id).first<{ key_epoch: number }>();
  if (!family) throw new ApiError(404, 'NOT_FOUND', '家庭不存在');
  const devices = await env.DB.prepare('SELECT id, status FROM devices WHERE family_id = ?').bind(me.family_id).all<{ id: string; status: string }>();
  const active = new Set((devices.results ?? []).filter((d) => d.status === 'active').map((d) => d.id));
  let maxEpoch = family.key_epoch;
  const stmts: D1Statement[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') throw new ApiError(400, 'BAD_REQUEST', 'envelope 无效');
    const e = raw as Record<string, unknown>;
    const deviceId = parseId(e.deviceId, 'deviceId');
    if (!active.has(deviceId)) throw new ApiError(409, 'DEVICE_REVOKED', '不能给已撤销的设备写入密钥');
    if (!isInt(e.epoch, 1, 100000)) throw new ApiError(400, 'BAD_REQUEST', 'epoch 无效');
    const iv = parseCipher(e.iv, 'iv');
    const wrapped = parseCipher(e.wrappedKey, 'wrappedKey');
    if (e.epoch > family.key_epoch + 1) throw new ApiError(409, 'EPOCH_TOO_NEW', '密钥代次跳跃过大');
    if (e.epoch > maxEpoch) maxEpoch = e.epoch;
    stmts.push(
      env.DB.prepare(
        `INSERT INTO key_envelopes (family_id, device_id, epoch, iv, wrapped_key, sender_pubkey, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(family_id, device_id, epoch) DO UPDATE SET iv = excluded.iv, wrapped_key = excluded.wrapped_key, sender_pubkey = excluded.sender_pubkey, created_at = excluded.created_at`,
      ).bind(me.family_id, deviceId, e.epoch, iv, wrapped, me.pubkey, now),
    );
  }
  if (maxEpoch > family.key_epoch) {
    stmts.push(env.DB.prepare('UPDATE families SET key_epoch = ? WHERE id = ? AND key_epoch < ?').bind(maxEpoch, me.family_id, maxEpoch));
  }
  await env.DB.batch(stmts);
  return json({ ok: true, keyEpoch: maxEpoch });
}

async function getEnvelopes(env: Env, me: DeviceRow): Promise<Response> {
  const rows = await env.DB.prepare(
    'SELECT epoch, iv, wrapped_key, sender_pubkey, created_at FROM key_envelopes WHERE family_id = ? AND device_id = ? ORDER BY epoch ASC',
  )
    .bind(me.family_id, me.id)
    .all<{ epoch: number; iv: string; wrapped_key: string; sender_pubkey: string; created_at: number }>();
  return json({
    ok: true,
    envelopes: (rows.results ?? []).map((r) => ({ epoch: r.epoch, iv: r.iv, wrappedKey: r.wrapped_key, senderPubkey: r.sender_pubkey, createdAt: r.created_at })),
  });
}

interface PushChange {
  id: string;
  kind: string;
  clientUpdatedAt: number;
  epoch: number;
  iv: string;
  ciphertext: string;
  deleted: boolean;
}

async function push(req: Request, env: Env, me: DeviceRow, now: number): Promise<Response> {
  const body = await readJson(req);
  const rawChanges = body.changes;
  if (!Array.isArray(rawChanges)) throw new ApiError(400, 'BAD_REQUEST', 'changes 无效');
  if (rawChanges.length > MAX_BATCH) throw new ApiError(413, 'BATCH_TOO_LARGE', `一次最多同步 ${MAX_BATCH} 条`);
  const changes: PushChange[] = [];
  for (const raw of rawChanges) {
    if (!raw || typeof raw !== 'object') throw new ApiError(400, 'BAD_REQUEST', '变更格式不正确');
    const c = raw as Record<string, unknown>;
    const id = parseId(c.id, 'id');
    if (typeof c.kind !== 'string' || !KINDS.has(c.kind)) throw new ApiError(400, 'BAD_REQUEST', 'kind 无效');
    if (typeof c.clientUpdatedAt !== 'number' || !Number.isFinite(c.clientUpdatedAt) || c.clientUpdatedAt <= 0) throw new ApiError(400, 'BAD_REQUEST', 'clientUpdatedAt 无效');
    if (!isInt(c.epoch, 1, 100000)) throw new ApiError(400, 'BAD_REQUEST', 'epoch 无效');
    const iv = parseCipher(c.iv, 'iv');
    const ciphertext = parseCipher(c.ciphertext, 'ciphertext');
    changes.push({
      id,
      kind: c.kind,
      clientUpdatedAt: Math.min(Math.floor(c.clientUpdatedAt), now + CLOCK_SKEW_MS),
      epoch: c.epoch,
      iv,
      ciphertext,
      deleted: c.deleted === true,
    });
  }

  const family = await env.DB.prepare('SELECT id, seq, key_epoch, bytes_used, items_count FROM families WHERE id = ?').bind(me.family_id).first<{ id: string; seq: number; key_epoch: number; bytes_used: number; items_count: number }>();
  if (!family) throw new ApiError(404, 'NOT_FOUND', '家庭不存在');
  let seq = family.seq;
  let bytesUsed = family.bytes_used;
  let itemsCount = family.items_count;
  const results: unknown[] = [];

  for (const c of changes) {
    if (c.epoch > family.key_epoch) {
      results.push({ id: c.id, status: 'error', code: 'EPOCH_TOO_NEW', message: '密钥代次尚未生效' });
      continue;
    }
    const bytes = b64Bytes(c.ciphertext);
    const cur = await env.DB.prepare(`SELECT ${ITEM_COLS} FROM items WHERE family_id = ? AND id = ?`).bind(me.family_id, c.id).first<ItemRow>();

    const newer =
      !cur ||
      c.clientUpdatedAt > cur.client_updated_at ||
      (c.clientUpdatedAt === cur.client_updated_at && me.id > cur.device_id);

    if (!newer && cur) {
      // Conflict loser: keep it in history, leave the head untouched.
      await env.DB.prepare(
        `INSERT INTO item_history (family_id, item_id, kind, rev, client_updated_at, device_id, epoch, iv, ciphertext, deleted, reason, archived_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'stale', ?)`,
      )
        .bind(me.family_id, c.id, c.kind, cur.rev + 1, c.clientUpdatedAt, me.id, c.epoch, c.iv, c.ciphertext, c.deleted ? 1 : 0, now)
        .run();
      results.push({ id: c.id, status: 'stale', item: itemWire(cur) });
      continue;
    }

    if (!cur) {
      if (itemsCount + 1 > MAX_ITEMS_PER_FAMILY || bytesUsed + bytes > MAX_BYTES_PER_FAMILY) {
        results.push({ id: c.id, status: 'error', code: 'QUOTA', message: '家庭同步空间已满' });
        continue;
      }
    } else if (bytesUsed - (await itemBytes(env, me.family_id, c.id)) + bytes > MAX_BYTES_PER_FAMILY) {
      results.push({ id: c.id, status: 'error', code: 'QUOTA', message: '家庭同步空间已满' });
      continue;
    }

    const nextSeqRow = await env.DB.prepare('UPDATE families SET seq = seq + 1 WHERE id = ? RETURNING seq').bind(me.family_id).first<{ seq: number }>();
    seq = nextSeqRow?.seq ?? seq + 1;

    if (cur) {
      // Archive the superseded head (its ciphertext was stored under its own epoch).
      await env.DB.prepare(
        `INSERT INTO item_history (family_id, item_id, kind, rev, client_updated_at, device_id, epoch, iv, ciphertext, deleted, reason, archived_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'superseded', ?)`,
      )
        .bind(me.family_id, cur.id, cur.kind, cur.rev, cur.client_updated_at, cur.device_id, cur.epoch, cur.iv, cur.ciphertext, cur.deleted, now)
        .run();
    }

    const oldBytes = cur ? await itemBytes(env, me.family_id, c.id) : 0;
    const rev = cur ? cur.rev + 1 : 1;
    const headStmt = cur
      ? env.DB.prepare(
          `UPDATE items SET kind = ?, seq = ?, rev = ?, client_updated_at = ?, device_id = ?, epoch = ?, iv = ?, ciphertext = ?, deleted = ?, bytes = ?, updated_at = ? WHERE family_id = ? AND id = ? AND rev = ?`,
        ).bind(c.kind, seq, rev, c.clientUpdatedAt, me.id, c.epoch, c.iv, c.ciphertext, c.deleted ? 1 : 0, bytes, now, me.family_id, c.id, cur.rev)
      : env.DB.prepare(
          `INSERT INTO items (family_id, id, kind, seq, rev, client_updated_at, device_id, epoch, iv, ciphertext, deleted, bytes, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).bind(me.family_id, c.id, c.kind, seq, c.clientUpdatedAt, me.id, c.epoch, c.iv, c.ciphertext, c.deleted ? 1 : 0, bytes, now);

    const stmts: D1Statement[] = [headStmt];
    if (!cur) {
      bytesUsed += bytes;
      itemsCount += 1;
      stmts.push(env.DB.prepare('UPDATE families SET bytes_used = ?, items_count = ? WHERE id = ?').bind(bytesUsed, itemsCount, me.family_id));
    } else if (bytes !== oldBytes) {
      bytesUsed += bytes - oldBytes;
      stmts.push(env.DB.prepare('UPDATE families SET bytes_used = ? WHERE id = ?').bind(bytesUsed, me.family_id));
    }
    stmts.push(
      env.DB.prepare(
        `DELETE FROM item_history WHERE family_id = ? AND item_id = ?
           AND (id NOT IN (SELECT id FROM item_history WHERE family_id = ? AND item_id = ? ORDER BY id DESC LIMIT ?) OR archived_at < ?)`,
      ).bind(me.family_id, c.id, me.family_id, c.id, HISTORY_PER_ITEM, now - HISTORY_RETENTION_MS),
    );
    await env.DB.batch(stmts);

    const head = await env.DB.prepare(`SELECT ${ITEM_COLS} FROM items WHERE family_id = ? AND id = ?`).bind(me.family_id, c.id).first<ItemRow>();
    results.push({ id: c.id, status: 'accepted', item: head ? itemWire(head) : null });
  }

  return json({ ok: true, results, seq });
}

async function itemBytes(env: Env, familyId: string, id: string): Promise<number> {
  const row = await env.DB.prepare('SELECT bytes FROM items WHERE family_id = ? AND id = ?').bind(familyId, id).first<{ bytes: number }>();
  return row?.bytes ?? 0;
}

async function pull(req: Request, env: Env, me: DeviceRow): Promise<Response> {
  const url = new URL(req.url);
  const sinceRaw = Number(url.searchParams.get('since') ?? '0');
  const limitRaw = Number(url.searchParams.get('limit') ?? '200');
  const since = Number.isFinite(sinceRaw) && sinceRaw >= 0 ? Math.floor(sinceRaw) : 0;
  const pageSize = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, Math.floor(limitRaw))) : 200;
  const rows = await env.DB.prepare(`SELECT ${ITEM_COLS} FROM items WHERE family_id = ? AND seq > ? ORDER BY seq ASC LIMIT ?`)
    .bind(me.family_id, since, pageSize + 1)
    .all<ItemRow>();
  const all = rows.results ?? [];
  const hasMore = all.length > pageSize;
  const page = hasMore ? all.slice(0, pageSize) : all;
  const nextSince = page.length > 0 ? page[page.length - 1].seq : since;
  return json({ ok: true, items: page.map(itemWire), nextSince, hasMore });
}

async function itemHistory(env: Env, me: DeviceRow, id: string): Promise<Response> {
  const rows = await env.DB.prepare(
    `SELECT rev, client_updated_at, device_id, epoch, iv, ciphertext, deleted, reason, archived_at
       FROM item_history WHERE family_id = ? AND item_id = ? ORDER BY id DESC LIMIT 50`,
  )
    .bind(me.family_id, id)
    .all<{ rev: number; client_updated_at: number; device_id: string; epoch: number; iv: string; ciphertext: string; deleted: number; reason: string; archived_at: number }>();
  return json({
    ok: true,
    history: (rows.results ?? []).map((r) => ({
      rev: r.rev,
      clientUpdatedAt: r.client_updated_at,
      deviceId: r.device_id,
      epoch: r.epoch,
      iv: r.iv,
      ciphertext: r.ciphertext,
      deleted: r.deleted === 1,
      reason: r.reason,
      archivedAt: r.archived_at,
    })),
  });
}

async function revokeDevice(env: Env, me: DeviceRow, targetId: string, now: number): Promise<Response> {
  const target = await env.DB.prepare('SELECT id, family_id, member_id, status FROM devices WHERE id = ? AND family_id = ?').bind(targetId, me.family_id).first<{ id: string; family_id: string; member_id: string; status: string }>();
  if (!target) throw new ApiError(404, 'NOT_FOUND', '没有找到这台设备');
  if (me.role !== 'owner' && target.member_id !== me.member_id) throw new ApiError(403, 'FORBIDDEN', '只有家庭创建者可以移除其他成员的设备');
  if (target.status === 'active') {
    if (target.id === me.id) {
      const others = await env.DB.prepare("SELECT COUNT(*) AS n FROM devices WHERE family_id = ? AND status = 'active' AND id != ?").bind(me.family_id, me.id).first<{ n: number }>();
      if (me.role === 'owner' && (others?.n ?? 0) === 0) throw new ApiError(409, 'LAST_DEVICE', '这是家庭里唯一在用的设备，不能移除自己');
    }
    await env.DB.prepare("UPDATE devices SET status = 'revoked', revoked_at = ? WHERE id = ?").bind(now, targetId).run();
  }
  return json({ ok: true, revoked: targetId });
}

async function renameDevice(req: Request, env: Env, me: DeviceRow): Promise<Response> {
  const body = await readJson(req);
  const nameIv = parseCipher(body.nameIv ?? '', 'nameIv');
  const nameCipher = parseCipher(body.nameCipher ?? '', 'nameCipher');
  await env.DB.prepare('UPDATE devices SET name_iv = ?, name_cipher = ? WHERE id = ?').bind(nameIv, nameCipher, me.id).run();
  return json({ ok: true });
}

async function deleteFamily(env: Env, me: DeviceRow): Promise<Response> {
  if (me.role !== 'owner') throw new ApiError(403, 'FORBIDDEN', '只有家庭创建者可以解散家庭');
  const fid = me.family_id;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM item_history WHERE family_id = ?').bind(fid),
    env.DB.prepare('DELETE FROM items WHERE family_id = ?').bind(fid),
    env.DB.prepare('DELETE FROM key_envelopes WHERE family_id = ?').bind(fid),
    env.DB.prepare('DELETE FROM invites WHERE family_id = ?').bind(fid),
    env.DB.prepare('DELETE FROM devices WHERE family_id = ?').bind(fid),
    env.DB.prepare('DELETE FROM members WHERE family_id = ?').bind(fid),
    env.DB.prepare('DELETE FROM families WHERE id = ?').bind(fid),
  ]);
  return json({ ok: true });
}

async function route(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const path = url.pathname;
  if (!path.startsWith(API)) return fail(404, 'NOT_FOUND', '接口不存在');
  const sub = path.slice(API.length) || '/';
  const method = req.method.toUpperCase();
  const now = Date.now();

  if (sub === '/health' && method === 'GET') {
    const row = await env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>();
    return json({ ok: true, db: row?.ok === 1, time: now });
  }
  if (sub === '/families' && method === 'POST') return createFamily(req, env, now);
  if (sub === '/invites/redeem' && method === 'POST') return redeemInvite(req, env, now);

  const me = await authenticate(req, env);
  // Touch last_seen_at at most once a minute to keep D1 write usage low.
  await env.DB.prepare('UPDATE devices SET last_seen_at = ? WHERE id = ? AND (last_seen_at IS NULL OR last_seen_at < ?)').bind(now, me.id, now - 60000).run();

  if (sub === '/family' && method === 'GET') return getFamily(env, me);
  if (sub === '/family' && method === 'DELETE') return deleteFamily(env, me);
  if (sub === '/invites' && method === 'POST') return createInvite(req, env, me, now);
  if (sub === '/keys/envelopes' && method === 'GET') return getEnvelopes(env, me);
  if (sub === '/keys/envelopes' && method === 'POST') return putEnvelopes(req, env, me, now);
  if (sub === '/sync/push' && method === 'POST') return push(req, env, me, now);
  if (sub === '/sync/pull' && method === 'GET') return pull(req, env, me);

  let m = /^\/items\/([A-Za-z0-9_-]{1,64})\/history$/.exec(sub);
  if (m && method === 'GET') return itemHistory(env, me, m[1]);
  if (sub === '/devices/me/name' && method === 'POST') return renameDevice(req, env, me);
  m = /^\/devices\/([A-Za-z0-9_-]{1,64})\/revoke$/.exec(sub);
  if (m && method === 'POST') return revokeDevice(env, me, m[1], now);

  throw new ApiError(404, 'NOT_FOUND', '接口不存在');
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (!url.pathname.startsWith(API)) {
      if (!env.ASSETS) return fail(404, 'NOT_FOUND', '资源不存在');
      return (env.ASSETS as { fetch: (r: Request) => Promise<Response> }).fetch(req);
    }
    try {
      return await route(req, env);
    } catch (e) {
      if (e instanceof ApiError) return fail(e.status, e.code, e.message);
      console.error('sync api error', e instanceof Error ? e.message : String(e));
      return fail(500, 'INTERNAL', '服务暂时不可用，请稍后再试');
    }
  },
};
