/**
 * 企业版背调的两道闸（2026-11-12）：每人每天几次、同一位客户同时只跑一次。只在企业通道用（stream.ts 开跑前查、跑完放）。
 *
 * 每人每天：客户页和首页合计，按北京日（UTC+8，没有夏令时，直接按偏移算）。数的是今天已经跑完记了用量的
 * （recordAiUse 记的 ai_use / research 那几条操作日志；企业版找公司那一下不记，点选候选接着背调才记，整次只算 1 次）+ 这一刻还在跑的——在跑的先登记再数，
 * 同一人连开几个标签页同时点也超不过去。没跑成（开头就出错、什么都没查到）的不记用量、不占次数。
 *
 * 同一位客户：在跑就挂一把锁（谁、几点开始的），第二个人 / 第二个标签页再发起直接拒；锁带超时（背调一次最长也就十来分钟，
 * 30 分钟还没放的当它是进程里丢了的，自动作废）。锁、在跑的名单都在这个 node 进程里：企业版私有部署是单个 node + systemd，
 * 重启时正在跑的背调本来也跟着断了，锁随之清空正好
 */
import { prisma } from "../prisma";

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

/* ---------------- 每人每天 ---------------- */

const 在跑的 = new Map<string, number>();

/** 今天已经跑完记了用量的次数（不含在跑的） */
export async function 今天背调了几次(userId: string, now = Date.now()): Promise<number> {
  return prisma.auditLog.count({ where: { userId, action: "ai_use", entityId: "research", at: { gte: 北京今天零点(now) } } });
}

/** 还剩几次（给按钮、确认那句话看）：今天跑完的 + 在跑的都算 */
export async function 今天还剩(userId: string, now = Date.now()): Promise<number> {
  return Math.max(0, 每人每天背调上限 - (await 今天背调了几次(userId, now)) - (在跑的.get(userId) ?? 0));
}

/**
 * 开跑前占一次：先登记在跑、再数（同一人同时点几下，后来的一定数得到先来的），超了就退掉登记、回那句话。
 * 回 放 = 跑完（不论成败）调一次，把在跑的那一次去掉；跑完记了用量的会在 今天背调了几次 里数到
 */
export async function 占一次(userId: string, now = Date.now()): Promise<{ ok: true; 放: () => void } | { ok: false; error: string }> {
  在跑的.set(userId, (在跑的.get(userId) ?? 0) + 1);
  let 放过 = false;
  const 放 = () => {
    if (放过) return;
    放过 = true;
    const n = (在跑的.get(userId) ?? 1) - 1;
    if (n > 0) 在跑的.set(userId, n);
    else 在跑的.delete(userId);
  };
  try {
    const 跑完的 = await 今天背调了几次(userId, now);
    if (跑完的 + (在跑的.get(userId) ?? 0) > 每人每天背调上限) {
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

export type 客户锁 = { userId: string; userName: string; at: number; 号: number };
const 客户锁们 = new Map<string, 客户锁>();
let 锁号 = 0;

/** 这位客户现在有没有在跑的（过了超时的当没有、顺手清掉） */
export function 客户在跑(customerId: string, now = Date.now()): 客户锁 | null {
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
  const 号 = ++锁号;
  客户锁们.set(customerId, { userId: who.id, userName: who.name, at: now, 号 });
  return {
    ok: true,
    放: () => {
      if (客户锁们.get(customerId)?.号 === 号) 客户锁们.delete(customerId);
    },
  };
}

/** 只给单测：清空两张表 */
export function 清空背调闸() {
  在跑的.clear();
  客户锁们.clear();
}
