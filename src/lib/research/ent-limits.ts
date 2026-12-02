/**
 * 企业版背调的两道闸（2026-11-12）：每人每天几次、同一位客户同时只跑一次。只在企业通道用（stream.ts 开跑前查、跑完放）。
 *
 * 每人每天：客户页和首页合计，按北京日（UTC+8，没有夏令时，直接按偏移算）。数的是今天已经跑完记了用量的
 * （recordAiUse 记的 ai_use / research 那几条操作日志；企业版找公司那一下不记，点选候选接着背调才记，整次只算 1 次）+ 这一刻还在跑的——在跑的先登记再数，
 * 同一人连开几个标签页同时点也超不过去。没跑成（开头就出错、什么都没查到）的不记用量、不占次数。
 *
 * 同一位客户：在跑就挂一把锁（谁、几点开始的），第二个人 / 第二个标签页再发起直接拒。
 *
 * 跨进程（11-28 审查）：c2 是多进程（WORKERS=4），请求会落到不同进程，所以「在跑」不能只放进程内存。
 *   - 客户锁：lib/proc-lock.ts 的锁文件，一位客户一把（rc-<客户号哈希>），谁、几点开始的放在锁的附带信息里，所有进程都看得到；
 *   - 每人在跑计数：每人最多 每人每天背调上限 个「名额锁」（rs-<人号哈希>-<序号>），占一次 = 占一个空的名额锁，数在跑 = 数被占着的名额锁；
 *   - 锁带心跳：占着的进程每 20 秒摸一次，进程崩了（pid 没了）马上算死锁、30 分钟没摸过的也作废；
 *   - 锁目录写不进去时 proc-lock 回「降级」锁（当占到了、别的进程看不到）：下面的进程内登记照样兜住本进程叠跑
 */
import crypto from "node:crypto";
import { prisma } from "../prisma";
import { 占锁, 看锁, type 锁 } from "../proc-lock";

/** 每人每天最多背调几次（客户页 + 首页合计，北京日）。要改就改这里 */
export const 每人每天背调上限 = 10;
/** 客户进行中锁多久自动作废 */
export const 客户锁超时毫秒 = 30 * 60_000;

const 北京偏移 = 8 * 3600_000;
const 一天 = 86400_000;
/** 北京日的零点（UTC 时刻） */
export function 北京今天零点(now = Date.now()): Date {
  return new Date(Math.floor((now + 北京偏移) / 一天) * 一天 - 北京偏移);
}

export const 超次话 = (上限: number) => `今天的背调次数用完了（每人每天 ${上限} 次，客户页和首页合计），明天再来`;
export const 客户在跑话 = (谁: string) => `${谁}正在背调这位客户，等这次跑完再看结果，不用再发起`;

/* ---------------- 锁名（proc-lock 的锁名只认字母数字 - _，≤64） ---------------- */

const 哈 = (x: string) => crypto.createHash("sha1").update(x).digest("hex").slice(0, 20);
const 客户锁名 = (customerId: string) => `rc-${哈(customerId)}`;
const 名额锁名 = (userId: string, 序: number) => `rs-${哈(userId)}-${序}`;
const 锁选 = { 过期毫秒: 客户锁超时毫秒 };

/* ---------------- 每人每天 ---------------- */

/** 本进程登记的在跑数：锁目录用不了（降级）时兜本进程；平时跨进程的数 ≥ 它 */
const 在跑的 = new Map<string, number>();

/** 今天已经跑完记了用量的次数（不含在跑的） */
export async function 今天背调了几次(userId: string, now = Date.now()): Promise<number> {
  return prisma.auditLog.count({ where: { userId, action: "ai_use", entityId: "research", at: { gte: 北京今天零点(now) } } });
}

/** 这一刻这个人在跑几次（所有进程合计：被占着的名额锁；和本进程自己登记的取大） */
export function 在跑几次(userId: string, now = Date.now()): number {
  let n = 0;
  for (let i = 0; i < 每人每天背调上限; i++) if (看锁(名额锁名(userId, i), { ...锁选, 现在: () => now })) n++;
  return Math.max(n, 在跑的.get(userId) ?? 0);
}

/** 还剩几次（给按钮、确认那句话看）：今天跑完的 + 在跑的都算 */
export async function 今天还剩(userId: string, now = Date.now()): Promise<number> {
  return Math.max(0, 每人每天背调上限 - (await 今天背调了几次(userId, now)) - 在跑几次(userId, now));
}

/**
 * 开跑前占一次：先登记在跑（占一个空的名额锁）、再数，超了就退掉登记、回那句话。
 * 回 放 = 跑完（不论成败）调一次，把在跑的那一次去掉；跑完记了用量的会在 今天背调了几次 里数到
 */
export async function 占一次(userId: string, now = Date.now()): Promise<{ ok: true; 放: () => void } | { ok: false; error: string }> {
  let 名额: 锁 | null = null;
  for (let i = 0; i < 每人每天背调上限 && !名额; i++) {
    const r = 占锁(名额锁名(userId, i), { ...锁选, 附: { userId }, 现在: () => now });
    if (r.ok) 名额 = r.锁;
  }
  在跑的.set(userId, (在跑的.get(userId) ?? 0) + 1);
  let 放过 = false;
  const 放 = () => {
    if (放过) return;
    放过 = true;
    名额?.放();
    const n = (在跑的.get(userId) ?? 1) - 1;
    if (n > 0) 在跑的.set(userId, n);
    else 在跑的.delete(userId);
  };
  try {
    // 名额锁全被占着 = 在跑的已经到顶，不用再数
    if (!名额) {
      放();
      return { ok: false, error: 超次话(每人每天背调上限) };
    }
    const 跑完的 = await 今天背调了几次(userId, now);
    if (跑完的 + 在跑几次(userId, now) > 每人每天背调上限) {
      放();
      return { ok: false, error: 超次话(每人每天背调上限) };
    }
    return { ok: true, 放 };
  } catch (e) {
    放();
    throw e;
  }
}

/* ---------------- 同一位客户 ---------------- */

export type 客户锁 = { userId: string; userName: string; at: number };
/** 本进程的登记（降级兜底） */
const 客户锁们 = new Map<string, 客户锁>();

/** 这位客户现在有没有在跑的（所有进程；过了超时的当没有） */
export function 客户在跑(customerId: string, now = Date.now()): 客户锁 | null {
  const 有 = 看锁(客户锁名(customerId), { ...锁选, 现在: () => now });
  if (有) {
    const 附 = (有.附 ?? {}) as Partial<客户锁>;
    return { userId: String(附.userId ?? ""), userName: String(附.userName ?? "有人"), at: typeof 附.at === "number" ? 附.at : Date.parse(有.开始) };
  }
  const l = 客户锁们.get(customerId);
  if (!l) return null;
  if (now - l.at > 客户锁超时毫秒) {
    客户锁们.delete(customerId);
    return null;
  }
  return l;
}

/** 给这位客户上锁：已有人在跑就拒（自己另一个标签页也算）。回 放 = 跑完调一次；只放自己上的那把 */
export function 锁客户(customerId: string, who: { id: string; name: string }, now = Date.now()): { ok: true; 放: () => void } | { ok: false; error: string; 锁: 客户锁 } {
  const 有 = 客户在跑(customerId, now);
  if (有) return { ok: false, error: 客户在跑话(有.userId === who.id ? "你在另一个页面" : 有.userName), 锁: 有 };
  const 登记: 客户锁 = { userId: who.id, userName: who.name, at: now };
  const r = 占锁(客户锁名(customerId), { ...锁选, 附: 登记, 现在: () => now });
  if (!r.ok) {
    // 抢的一瞬间被别的进程占了
    const 谁 = (r.占着的?.附 ?? {}) as Partial<客户锁>;
    const 锁: 客户锁 = { userId: String(谁.userId ?? ""), userName: String(谁.userName ?? "有人"), at: typeof 谁.at === "number" ? 谁.at : now };
    return { ok: false, error: 客户在跑话(锁.userId === who.id ? "你在另一个页面" : 锁.userName), 锁 };
  }
  客户锁们.set(customerId, 登记);
  return {
    ok: true,
    放: () => {
      r.锁.放();
      if (客户锁们.get(customerId) === 登记) 客户锁们.delete(customerId);
    },
  };
}

/** 只给单测：清空本进程登记（锁文件在测试自己的锁目录里，由测试删） */
export function 清空背调闸() {
  在跑的.clear();
  客户锁们.clear();
}
