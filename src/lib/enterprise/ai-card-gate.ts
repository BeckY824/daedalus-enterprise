/**
 * 「AI 复盘」「战前速览」花钱前的两道闸（1213A 审后修），放在计量之前，两个动作共用：
 *   1. 在途去重：按「人 + 项目 + 种」，同一个人对同一个项目同一种卡还有一笔在生成，后到的直接拒（不调模型、不冻结）。
 *      双标签页同时点、连点、重试风暴只会有一笔调用。
 *   2. 每人每日次数：两个动作合计，北京自然日，非计量模式也生效；常量 每人每日次数（lib/ai-card-entry.ts）一处。
 *
 * 多进程可靠：不新建表，记在已有的 Setting（键值，key 唯一）里，读和写落进同一个 SQLite 写事务（查完再写，
 * 别的进程同时写会撞库忙、整段重来，所以「查到没有 → 写」之间没有缝）。
 *   - 在途键 `ai-card-flight|用户|种|项目` 值 = `起始毫秒|占位令牌`；时刻差的绝对值超过 在途最长毫秒（比模型超时长；早到晚到都按绝对值，双标签 / 多进程时钟略有差也算在途）视为崩掉的残留，可被接手；
 *     放掉时只删自己令牌的那一行（接手之后原主晚到的放掉不会误删新主人的）。
 *   - 次数键 `ai-card-day|用户` 值 = `北京日|次数`；每人一行、换了日原地覆盖从 1 重来，不按日期另起新行（行数 = 用过的人数，不随天数长）。
 *   - 清理：占在途时顺手删这个人名下已过期的在途残留行。这些键不进设置页（设置页按固定 key 读）、不同步（同步的设置 只有 business）、不写操作日志（这里直接写库、不走 recordAudit）。
 * 时钟全部由调用方注入（默认真实现在），不写死日期。
 */
import { 查完再写 } from "@/lib/check-then-write";
import { beijingDay } from "@/lib/business-clock";
import { 系统写 } from "@/lib/team-scope";
import { 正在切换视图 } from "@/lib/enterprise/view-as";
import { 每人每日次数, 次数用完话, 在生成中话, type AI卡种 } from "@/lib/ai-card-entry";

/** 比最长的一次模型等待（等模型毫秒 60s / 速览 120s）再宽一点：超过这么久还占着的当作崩掉的残留 */
export const 在途最长毫秒 = 180_000;

const 在途键 = (人: string, 种: AI卡种, 项目: string) => `ai-card-flight|${人}|${种}|${项目}`;
const 在途键头 = (人: string) => `ai-card-flight|${人}|`;
const 次数键 = (人: string) => `ai-card-day|${人}`;

/** 占位和次数是系统自己记的账，不是这个人在改数据：纯教练、只读管理员看得到速览就该点得动（T-1420）。切换视图照样拦 */
const 记账: typeof 查完再写 = async (fn, ...余) => ((await 正在切换视图()) ? 查完再写(fn, ...余) : 系统写(() => 查完再写(fn, ...余)));

export type 占位结果 = { ok: true; 令牌: string } | { ok: false; error: string };

/** 占在途：已有且没过期 → 拒（正在生成中）；否则占下，回令牌 */
export async function 占在途(人: string, 种: AI卡种, 项目: string, 现在: Date = new Date()): Promise<占位结果> {
  const key = 在途键(人, 种, 项目);
  const 令牌 = globalThis.crypto.randomUUID();
  const 起 = 现在.getTime();
  return 记账(async (tx) => {
    // 顺手清：这个人名下已过期的在途占位（崩掉的残留，别的项目 / 别的种留下的）一并删，Setting 不会因崩溃残留越长越多
    const 旧们 = await tx.setting.findMany({ where: { key: { startsWith: 在途键头(人) } }, select: { key: true, value: true } });
    for (const r of 旧们) {
      if (r.key === key || !r.key.startsWith(在途键头(人))) continue;
      const 旧起 = Number(r.value.split("|")[0]);
      if (!Number.isFinite(旧起) || Math.abs(起 - 旧起) >= 在途最长毫秒) await tx.setting.delete({ where: { key: r.key } });
    }
    const 行 = await tx.setting.findUnique({ where: { key } });
    if (行) {
      const 旧起 = Number(行.value.split("|")[0]);
      if (Number.isFinite(旧起) && Math.abs(起 - 旧起) < 在途最长毫秒) return { ok: false as const, error: 在生成中话[种] };
    }
    const value = `${起}|${令牌}`;
    await tx.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
    return { ok: true as const, 令牌 };
  });
}

/** 放在途：只删自己令牌的那一行；出错不抛（放不掉也只是占到过期） */
export async function 放在途(人: string, 种: AI卡种, 项目: string, 令牌: string): Promise<void> {
  const key = 在途键(人, 种, 项目);
  try {
    await 记账(async (tx) => {
      const 行 = await tx.setting.findUnique({ where: { key } });
      if (行 && 行.value.split("|")[1] === 令牌) await tx.setting.delete({ where: { key } });
    });
  } catch (e) {
    console.warn("ai-card-gate：放在途失败，等它过期", e);
  }
}

/** 记一次并判上限：到上限回拒话（不加数）；没到就加一。日界 = 北京自然日（按注入的现在算） */
export async function 占今日次数(人: string, 现在: Date = new Date(), 上限: number = 每人每日次数): Promise<{ ok: true; 已用: number } | { ok: false; error: string }> {
  const key = 次数键(人);
  const 今天 = beijingDay(现在);
  return 记账(async (tx) => {
    const 行 = await tx.setting.findUnique({ where: { key } });
    const [日, 数] = 行 ? 行.value.split("|") : ["", "0"];
    const 已用 = 日 === 今天 ? Number(数) || 0 : 0;
    if (已用 >= 上限) return { ok: false as const, error: 次数用完话 };
    const value = `${今天}|${已用 + 1}`;
    await tx.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
    return { ok: true as const, 已用: 已用 + 1 };
  });
}

/** 两道闸连着过：先在途、再次数（被在途拒的不占次数；次数拒的把在途放掉）；过了回「放」函数，调用方在 finally 里调 */
export async function 过花钱闸(人: string, 种: AI卡种, 项目: string, 现在: Date = new Date()): Promise<{ ok: true; 放: () => Promise<void> } | { ok: false; error: string }> {
  const 占 = await 占在途(人, 种, 项目, 现在);
  if (!占.ok) return 占;
  const 放 = () => 放在途(人, 种, 项目, 占.令牌);
  try {
    const 次 = await 占今日次数(人, 现在);
    if (!次.ok) {
      await 放();
      return 次;
    }
  } catch (e) {
    await 放();
    throw e;
  }
  return { ok: true, 放 };
}
