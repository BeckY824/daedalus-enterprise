/**
 * 系统设置的读写。
 *
 * 一张键值表，每个 key 存一段 JSON。读取走进程内缓存，写入时整体失效——
 * 设置改动极少、读取却在每个请求里都有（术语、AI 是否可用），
 * 不缓存的话每次渲染都多一次查库；而缓存粒度做到"整体"就够了，
 * 没必要为几个 key 维护逐项失效。
 *
 * **缓存必须按工作区分开。** 托管版是一个进程伺候所有工作区，
 * 而 `prisma.setting.findMany()` 那一行才按租户路由——缓存命中时它根本跑不到。
 * 曾经这里是一个全局 Map：谁先访问谁把缓存填上，之后**所有**工作区读到的
 * 都是那一份，业务术语串、AI 接口地址串，连加密的 Key 也串（同一个进程、
 * 同一把 AUTH_SECRET，解得开）。隔离做在了数据库层，读取却在数据库层之前
 * 就被缓存截胡了。
 *
 * 敏感值（API Key）不能明文落库：数据库备份文件会被拷来拷去，
 * 备份里带着明文 key 等于把 key 发出去。这里用 AUTH_SECRET 派生的密钥
 * 做 AES-256-GCM 加密，换了 AUTH_SECRET 旧 key 就解不出来——这是预期行为，
 * 重填一次即可。
 */
import type { PrismaClient } from "@/generated/prisma";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { prisma } from "./prisma";
import { readSecret } from "./secret";
import { 库指纹 } from "./home-cache";
import { 读通道开着 } from "./read-pool";
import { 从设置换上待认领起点 } from "@/lib/project-core/pending-claim-start";
import { 从设置换上交接痕起点 } from "./enterprise/offboard-creator";

/**
 * 一格缓存：载入时的库指纹（lib/home-cache 库指纹，-shm 里的 WAL 索引头，任何进程、任何脚本提交都会变）。
 * 多个进程共用一个库（11-16 用满 4 核）：别的进程改了权限、规则、记号，本进程不能没有时限地用旧副本——
 * 读之前比一下指纹，变了就重读整张表（几十行，一句 SELECT）。拿不到指纹（不是 WAL、相对路径）时最多用 兜底毫秒。
 */
type 份 = { 值: Map<string, string>; 指纹: string | null; 到: number };
const g = globalThis as unknown as {
  __settingsCache?: Map<string, 份>;
  /** 同一格正在读的那一次：同时来的人等它，不各读一遍 */
  __settingsLoading?: Map<string, Promise<Map<string, string>>>;
};

/** 拿不到库指纹时，一份设置最多用几毫秒 */
export const 兜底毫秒 = 3_000;

function 现指纹(): string | null {
  return 库指纹();
}

function 还新(x: 份, 指纹: string | null): boolean {
  return 指纹 !== null && x.指纹 !== null ? x.指纹 === 指纹 : x.到 > Date.now();
}

/** 只有一个库，固定一格 */
const 缓存格 = ":single";

/**
 * 旧了怎么办：
 * - 企业版只读通道开着：现读（走只读通道，不排在写连接上的事务后面），读好再给——权限改了要马上生效；
 * - 只读通道关着（只有那 1 条写连接）：先给旧的、后台重读一次。这一句常落在交互式事务里，
 *   现读要等事务放连接、等到事务超时（同 team-scope 现在的限定）；后台那一句排在事务后面，提交了就换上。
 * 本进程自己写过设置（invalidateSettingsCache）不给旧的：整格清掉，下一次一定现读
 */
async function loadAll(): Promise<Map<string, string>> {
  const 格 = 缓存格;
  const 有 = (g.__settingsCache ??= new Map()).get(格);
  if (有 && 还新(有, 现指纹())) return 有.值;
  if (有 && !读通道开着()) {
    void 重读(格).catch(() => {});
    return 有.值;
  }
  return 重读(格);
}

function 重读(格: string): Promise<Map<string, string>> {
  const 全部 = (g.__settingsCache ??= new Map());
  const 在读 = (g.__settingsLoading ??= new Map());
  const 已在读 = 在读.get(格);
  if (已在读) return 已在读;
  // 先取指纹再读：读的过程中有人提交，存下的是旧指纹，下一次一比就重读
  const 指纹 = 现指纹();
  const p = prisma.setting
    .findMany()
    .then((rows) => {
      const m = new Map(rows.map((r) => [r.key, r.value]));
      // 读的过程中本进程写过设置（整个换了一份）：这次读到的可能是写之前的，不放
      if (g.__settingsCache === 全部) 全部.set(格, { 值: m, 指纹, 到: Date.now() + 兜底毫秒 });
      // 待认领两个沟通起点与导入回填两个起点（12-05 起存 Setting、不写死在代码里）：同步取用的 where 要用，读到就换上进程里那份（托管版多工作区不换）
      从设置换上待认领起点((k) => m.get(k));
      从设置换上交接痕起点((k) => m.get(k));
      return m;
    })
    .finally(() => {
      if (在读.get(格) === p) 在读.delete(格);
    });
  在读.set(格, p);
  return p;
}

/**
 * 测试与写入后调用：让下一次读取重新查库。
 * 整个清掉而不是只清当前那一格——写设置是极少发生的动作，
 * 多查几次库换一个「不会漏清」的简单规则，划算。正在读的那几次也不认了（可能读到写之前的）
 */
export function invalidateSettingsCache() {
  g.__settingsCache = new Map();
  g.__settingsLoading = new Map();
}

/**
 * 某个前缀下的全部设置原值，走同一份缓存（不另查库）。能力开关（lib/capability-store.ts）原来每 3 秒另发一句
 * `Setting WHERE key LIKE 'enterprise.cap.%'`：什么时候撞上全看时钟，查询条数用例时多时少一句（12-14）；
 * 改成读这份已按库指纹校验的缓存，不再多一句，也不比原来旧
 */
export async function 设置原值按前缀(前缀: string): Promise<Map<string, string>> {
  const all = await loadAll();
  const 出 = new Map<string, string>();
  for (const [k, v] of all) if (k.startsWith(前缀)) 出.set(k, v);
  return 出;
}

/** 几个 key 原样存的字符串（不解析），走同一份缓存；库里没有的 key 不在结果里 */
export async function 设置原值们(keys: readonly string[]): Promise<Map<string, string>> {
  const all = await loadAll();
  const 出 = new Map<string, string>();
  for (const k of keys) {
    const v = all.get(k);
    if (v !== undefined) 出.set(k, v);
  }
  return 出;
}
export async function getSetting<T>(key: string): Promise<T | null> {
  const all = await loadAll();
  const raw = all.get(key);
  if (raw === undefined) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export async function setSetting(key: string, value: unknown): Promise<void> {
  const raw = JSON.stringify(value);
  await prisma.setting.upsert({
    where: { key },
    update: { value: raw },
    create: { key, value: raw },
  });
  invalidateSettingsCache();
}

/** 库里此刻的原文，不走缓存；没有这个 key = null */
export async function 读设置原文(key: string, db: { setting: Pick<PrismaClient["setting"], "findUnique"> } = prisma): Promise<string | null> {
  return (await db.setting.findUnique({ where: { key } }))?.value ?? null;
}

/* 下面几个在传进来的库（事务里传 tx）上写原文：不清缓存，事务提交后调用处自己调 invalidateSettingsCache */
type 设置库 = { setting: PrismaClient["setting"] };
/** 没有就建、有就盖 */
export function 存设置原文(db: 设置库, key: string, value: string) {
  return db.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
}
/** 没有才建、有就原样留着；回库里现在那一行 */
export function 没有才存设置原文(db: 设置库, key: string, value: string) {
  return db.setting.upsert({ where: { key }, update: {}, create: { key, value } });
}
/** 只改已有的，没有就抛错 */
export function 改设置原文(db: 设置库, key: string, value: string) {
  return db.setting.update({ where: { key }, data: { value } });
}
/** 删掉这个 key；没有也不报错，回删了几个 */
export function 删设置(db: 设置库, key: string) {
  return db.setting.deleteMany({ where: { key } });
}

/** 比对后写：只有库里还是读到的那份原文才写成（原文 null = 当时没有这个 key，靠主键撞来判别人刚建过） */
export async function 比对写设置(key: string, 原文: string | null, 新文: string): Promise<boolean> {
  const 成 = 原文 == null
    ? await prisma.setting.create({ data: { key, value: 新文 } }).then(() => true, (e: { code?: string }) => { if (e?.code === "P2002") return false; throw e; }) // 只认撞主键＝别人刚存；锁超时等库错误照常抛
    : (await prisma.setting.updateMany({ where: { key, value: 原文 }, data: { value: 新文 } })).count === 1;
  invalidateSettingsCache();
  return 成;
}

/** 取走一个 key：回它的原文并删掉；没有、或被别处先取走 = null */
export async function 取走设置(key: string): Promise<string | null> {
  const 行 = await prisma.setting.findUnique({ where: { key } });
  if (!行) return null;
  const 删 = await prisma.setting.deleteMany({ where: { key } });
  if (!删.count) return null;
  invalidateSettingsCache();
  return 行.value;
}

/* ---------- 敏感值加解密 ---------- */

function derivedKey(): Buffer {
  // 与会话密钥同源但不相同：加个用途前缀再哈希，避免一把钥匙两处用
  return createHash("sha256").update(`setting-secret:${readSecret()}`).digest();
}

const PREFIX = "enc:v1:";

export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", derivedKey(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return PREFIX + Buffer.concat([iv, tag, data]).toString("base64");
}

/** 解不出来（密钥换了、数据损坏）返回 null，调用方按"没配"处理 */
export function decryptSecret(stored: string): string | null {
  if (!stored.startsWith(PREFIX)) return null;
  try {
    const buf = Buffer.from(stored.slice(PREFIX.length), "base64");
    const iv = buf.subarray(0, 12);
    const tag = buf.subarray(12, 28);
    const data = buf.subarray(28);
    const decipher = createDecipheriv("aes-256-gcm", derivedKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/** 界面回显用：只露尾 4 位 */
export function maskSecret(plain: string): string {
  if (plain.length <= 4) return "****";
  return `****${plain.slice(-4)}`;
}
