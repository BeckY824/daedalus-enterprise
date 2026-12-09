/**
 * 试验田关掉 dedup-trace（去重留痕）后，撞号确认卡照常弹、只是不写台账（12-06 用户定，取代「关着不弹卡」）。
 * 台账行没有了，卡上的「撞号id」换成服务端加密的无台账凭据（"off." 开头），「不是同一客户」的放行记在本人浏览器里一个加密 cookie 里；
 * 服务端什么都不落库。两样都由服务端加密（AES-256-GCM）、绑本人、24 小时过期，前端改不了；确认时服务端重新判这位客户还用不用点。
 * c2 与非试验田授权 dedup-trace 恒开：不走这里，台账行 id 照旧（见 dupe-ledger.ts 记撞号）。
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { readSecretStrict } from "@/lib/secret";

export const 无台账前缀 = "off.";
export const 否记忆cookie = "ent_dedup_no";
const 有效小时 = 24;
/** cookie 里最多留这么多条（够一个人一天点的；超了丢最老的） */
const 最多条 = 20;
/** cookie 值（编码、带签名后）最多这么多字节，浏览器单个 cookie 上限约 4096；超了从最老的丢起（长中文名占得多） */
const cookie字节上限 = 3500;

export type 无台账凭据 = { u: string; c: string; kt: string; kv: string; e?: string; x: number };
export type 否记忆 = { c: string; kv: string; x: number };

/** 凭据加密用的子密钥：和签名子密钥域隔离（前缀不同） */
const 加密密钥 = () => createHash("sha256").update(`dedup-off-pass-enc:${readSecretStrict()}`).digest();
const 过期于 = (现在: Date) => Math.floor(现在.getTime() / 1000) + 有效小时 * 3600;

/** 签一张撞号确认卡的凭据（绑 本人 + 客户 + 键 + 来源入口）。正文 AES-256-GCM 加密：前端看不到客户 id，改一个字节就解不开 */
export function 签无台账凭据(d: { userId: string; customerId: string; keyType: string; keyValue: string; entry?: string }, 现在: Date = new Date()): string {
  const p: 无台账凭据 = { u: d.userId, c: d.customerId, kt: d.keyType, kv: d.keyValue.slice(0, 200), ...(d.entry ? { e: d.entry } : {}), x: 过期于(现在) };
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", 加密密钥(), iv);
  const 密 = Buffer.concat([c.update(JSON.stringify(p), "utf8"), c.final()]);
  return `${无台账前缀}${Buffer.concat([iv, c.getAuthTag(), 密]).toString("base64url")}`;
}

export const 是无台账凭据 = (s: unknown): s is string => typeof s === "string" && s.startsWith(无台账前缀);

/** 验凭据：能解开（GCM 认证过）、没过期、是本人的才回内容 */
export function 验无台账凭据(token: unknown, 我: string, 现在: Date = new Date()): 无台账凭据 | null {
  if (!是无台账凭据(token)) return null;
  try {
    const 包 = Buffer.from(token.slice(无台账前缀.length), "base64url");
    if (包.length < 12 + 16 + 2) return null;
    const d = createDecipheriv("aes-256-gcm", 加密密钥(), 包.subarray(0, 12));
    d.setAuthTag(包.subarray(12, 28));
    const p = JSON.parse(Buffer.concat([d.update(包.subarray(28)), d.final()]).toString("utf8")) as 无台账凭据;
    if (!p || p.u !== 我 || typeof p.c !== "string" || typeof p.kt !== "string" || typeof p.kv !== "string" || typeof p.x !== "number") return null;
    return p.x < Math.floor(现在.getTime() / 1000) ? null : p;
  } catch { return null; }
}

/** cookie 读写口子（生产走 next/headers；测试注入） */
export type 否记忆存取 = { 读: () => Promise<string | undefined>; 写: (值: string) => Promise<void> };
let 存取: 否记忆存取 | null = null;
export function 注入否记忆存取(x: 否记忆存取 | null): void { 存取 = x; }
async function 取存取(): Promise<否记忆存取 | null> {
  if (存取) return 存取;
  try {
    const { cookies } = await import("next/headers");
    const jar = await cookies();
    return {
      读: async () => jar.get(否记忆cookie)?.value,
      写: async (v) => { jar.set(否记忆cookie, v, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 有效小时 * 3600 }); },
    };
  } catch { return null; } // 不在请求里（定时任务、脚本）：没有记忆
}

/** 否记忆 cookie 值：整段 AES-256-GCM 加密（和凭据同一把加密子密钥），前端看不到客户 id / 号码；绑本人（附加认证数据），换人 / 改一个字节解不开 */
function 封(a: 否记忆[], 我: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", 加密密钥(), iv);
  c.setAAD(Buffer.from(`${否记忆cookie}|${我}`));
  const 密 = Buffer.concat([c.update(JSON.stringify(a), "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), 密]).toString("base64url");
}

function 拆(值: string | undefined, 我: string, 现在: Date): 否记忆[] {
  if (!值) return [];
  try {
    const 包 = Buffer.from(值, "base64url");
    if (包.length < 12 + 16 + 2) return [];
    const d = createDecipheriv("aes-256-gcm", 加密密钥(), 包.subarray(0, 12));
    d.setAAD(Buffer.from(`${否记忆cookie}|${我}`));
    d.setAuthTag(包.subarray(12, 28));
    const a = JSON.parse(Buffer.concat([d.update(包.subarray(28)), d.final()]).toString("utf8")) as 否记忆[];
    const 今 = Math.floor(现在.getTime() / 1000);
    return Array.isArray(a) ? a.filter((r) => r && typeof r.c === "string" && typeof r.kv === "string" && typeof r.x === "number" && r.x >= 今) : [];
  } catch { return []; } // 解不开一律当空
}

/** 本人当前的「不是同一客户」记忆（没有 / 验不过 / 不在请求里 = 空） */
export async function 读否记忆(我: string, 现在: Date = new Date()): Promise<否记忆[]> {
  const s = await 取存取();
  if (!s) return [];
  try { return 拆(await s.读(), 我, 现在); } catch { return []; }
}

/** 记一条「不是同一客户」（同客户同键的覆盖；只留最近 最多条 条） */
export async function 记否(我: string, customerId: string, keyValue: string, 现在: Date = new Date()): Promise<boolean> {
  const s = await 取存取();
  if (!s) return false;
  try {
    const 旧 = 拆(await s.读(), 我, 现在).filter((r) => !(r.c === customerId && r.kv === keyValue.slice(0, 200)));
    let 新 = [...旧, { c: customerId, kv: keyValue.slice(0, 200), x: 过期于(现在) }].slice(-最多条);
    const 编 = (a: 否记忆[]) => 封(a, 我);
    // 按编码后的字节算：超了从最老的丢起，至少留下这一条
    while (新.length > 1 && Buffer.byteLength(编(新)) > cookie字节上限) 新 = 新.slice(1);
    await s.写(编(新));
    return true;
  } catch { return false; }
}
