/** 判定词表的读取和拼装（T-1798） */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 默认占位词, 占位词键, 默认敷衍词, 敷衍词键, 二期起键, 整词起键, 首条起键, 首条字数键, 首条词数键, 首条默认字数, 首条默认词数, 规整占位词, type 判定词表 } from "@/lib/biz-core/tri-state-quota";
import { 短句键们, 挂短句 } from "@/lib/biz-core/short-judge-keys";
import { 分段查 } from "@/lib/biz-core/chunk-400";

/**
 * 占位词表（T2）：读 Setting 占位词键，没存 / 存坏了用默认词表。db 传 tx 时在事务里读（不走设置缓存）。
 * 二期（P-沟通-16 ②）：同时读敷衍短句词表（敷衍词键），挂在返回的数组上（判定词表.敷衍），
 * 所有把它递给 有内容的沟通 / 无效沟通原因of 的地方（拨钟、额度、提示）一起认，不用改签名
 */
export const 判定词表键们: readonly string[] = [占位词键, 敷衍词键, 二期起键, 整词起键, 首条起键, 首条字数键, 首条词数键, ...短句键们];

export async function 读占位词(db: Pick<Prisma.TransactionClient, "setting"> = prisma): Promise<判定词表> {
  return 按行造词表(await 分段查(判定词表键们, (段) => db.setting.findMany({ where: { key: { in: 段 } }, select: { key: true, value: true } })));
}

/** 从设置行（key + 原字符串）造判定词表：占位词、敷衍词、二期起、首条新门槛一起带上。页面走设置缓存读行时也用它（E-864：不带首条，详情页历史标记和附件有效永远不出） */
export function 按行造词表(行们: readonly { key: string; value: string }[]): 判定词表 {
  const 读 = (键: string, 默认: readonly string[]): readonly string[] => {
    const 行 = 行们.find((x) => x.key === 键);
    if (!行) return 默认;
    try {
      return 规整占位词(JSON.parse(行.value)) ?? 默认;
    } catch {
      return 默认;
    }
  };
  // 启用时刻（二期起 / 整词起 / 首条起）：只读，不写库（读路径不带副作用）。没存 / 存坏了 = null = 未启用；上线前由 scripts/ent-meaningless-p2-start.ts 等预写
  const 读时刻 = (键: string): Date | null => {
    const 行 = 行们.find((x) => x.key === 键);
    try { const d = new Date(JSON.parse(行?.value ?? "null")); return 行 && !Number.isNaN(d.getTime()) ? d : null; } catch { return null; }
  };
  const 起 = 读时刻(二期起键);
  // 敷衍词表、二期启用时刻挂在数组上但不可枚举：比较、序列化都只看占位词本身
  const 表 = Object.defineProperty([...读(占位词键, 默认占位词)], "敷衍", { value: 读(敷衍词键, 默认敷衍词), enumerable: false });
  Object.defineProperty(表, "二期起", { value: 起, enumerable: false });
  Object.defineProperty(表, "整词起", { value: 读时刻(整词起键), enumerable: false }); // 整词重复启用时刻（T-0460）
  // E-843 首条有效新门槛：没存启用时刻 = 不启用（全部照老门槛）。字数、词数坏了 / 小于 1 用默认
  const 数 = (键: string, 默认: number): number => {
    const 行 = 行们.find((x) => x.key === 键);
    if (!行) return 默认;
    try { const n = Number(JSON.parse(行.value)); return Number.isInteger(n) && n >= 1 && n <= 200 ? n : 默认; } catch { return 默认; }
  };
  const 首起 = 读时刻(首条起键); 挂短句(表, 行们); // 首条起；T-1384 短句
  return Object.defineProperty(表, "首条", { value: 首起 ? { 起: 首起, 字: 数(首条字数键, 首条默认字数), 词: 数(首条词数键, 首条默认词数) } : null, enumerable: false });
}
