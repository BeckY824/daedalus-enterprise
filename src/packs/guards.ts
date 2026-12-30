/**
 * 装配层第二份登记表（解耦，T-1707）：合并、撤回、重导前各包要拦的检查和要数的钱。和 assembly.ts 分开，是因为那边引飞书卡片等大件。
 * 底座里能引它的只有 tests/block-boundary.test.ts 名单里的文件。登记表同样只许写死的 import 常量。
 */
import { 装着 } from "./installed";
import { 有财务记录 } from "@/packs/finance/lib/board/has-records";
import { 钱 } from "@/packs/finance/lib/board/merge-money";
import { 发货堵走 } from "@/packs/finance/lib/board/shipment-gate";
import { 读财务数据 } from "@/packs/finance/lib/finance-required-db";
import { 取消改回拦 } from "@/packs/finance/lib/board/cancel-revert";
import { 已开票了, 开票按金额开着, 开票条件 } from "@/packs/finance/lib/invoiced-state";
import { 改写已开票列 } from "@/packs/finance/lib/proof-db";
import { 红冲清零号们 } from "@/packs/finance/lib/red-zero";
import type { 包名, 拦位置, 拦料, 拦检查, 合并数钱项, 钱库 } from "@/lib/pack-slots";

/** 同一位置内按这里的先后跑，第一句话就停 */
const 拦检查表: { readonly [位 in 拦位置]: readonly 拦检查<位>[] } = {
  删前财务记录: [
    { 包: "财务", 查: async (tx, id) => ((await tx.project.count({ where: { id, ...有财务记录 } })) ? "项目下有财务记录" : null) }, // 财务板块（T-1056）
  ],
  删前已开票: [
    // 去勾选开着：读已开票金额 > 0（金额第二刀 D）；关着读旧勾选
    {
      包: "财务",
      查: async (_tx, id, 料) => {
        const 按金额 = 开票按金额开着();
        return 已开票了((await 改写已开票列([{ ...料, id }]))[0], 按金额) ? (按金额 ? "项目已有已开票金额" : "项目勾过已开票") : null;
      },
    },
  ],
  节点退回: [
    {
      包: "财务",
      查: async (tx, _id, { p, 话 }) => {
        const 账 = await 读财务数据(tx, p as Parameters<typeof 读财务数据>[1]);
        return 账.回款们.length || 账.已开票 ? 话 : null;
      },
    },
  ],
  改结局: [{ 包: "财务", 查: (tx, id, 料) => 取消改回拦(tx, id, 料.status) }],
  导入过备货: [{ 包: "财务", 查: (tx, id, 料) => 发货堵走(tx, { id, ...料.原 }, 料.到, 料.点交付) }],
};

const 合并数钱表: readonly 合并数钱项[] = [{ 包: "财务", 数: 钱 }];

/** 这个位置上装着的检查挨个问，回第一句拦的话；都不拦 = null。出错不接，整笔往外抛 */
export async function 过拦<位 extends 拦位置>(位: 位, tx: Parameters<拦检查<位>["查"]>[0], 项目id: string, 料: 拦料[位], 装: (包: 包名) => boolean = 装着): Promise<string | null> {
  for (const 检查 of 拦检查表[位]) {
    if (!装(检查.包)) continue;
    const 话 = await 检查.查(tx, 项目id, 料);
    if (话) return 话;
  }
  return null;
}

/** 合并前数项目上的钱；没装管钱的包全记 0 */
export async function 合并数钱(db: 钱库, 项目id: string, 装: (包: 包名) => boolean = 装着): ReturnType<合并数钱项["数"]> {
  const 和: Awaited<ReturnType<合并数钱项["数"]>> = { 回款: 0, 提成: 0, 合同: 0, 发票: 0, 费用: 0 };
  for (const 项 of 合并数钱表) {
    if (!装(项.包)) continue;
    for (const [键, 数] of Object.entries(await 项.数(db, 项目id)) as [keyof typeof 和, number][]) 和[键] = (和[键] ?? 0) + 数;
  }
  return 和;
}

/** 合并拦已开票用的三个读法（lib/enterprise/project-merge.ts）。没装管钱的包 = 「按金额开票」关着时的样子：只认旧勾选 */
export const 合并已开票 = (p: 拦料["删前已开票"], 装: (包: 包名) => boolean = 装着): boolean => (装("财务") ? 已开票了(p, 开票按金额开着()) : !!p.invoiced);

export async function 合并改写开票<T extends Parameters<typeof 改写已开票列>[0][number]>(行们: T[], 装: (包: 包名) => boolean = 装着): Promise<T[]> {
  return 装("财务") ? 改写已开票列(行们) : 行们;
}

/** 库里筛「没开票 / 已开票」的条件 */
export async function 合并开票条件(db: Parameters<typeof 红冲清零号们>[0], 装: (包: 包名) => boolean = 装着) {
  if (!装("财务")) return { 没开: { invoiced: false }, 已开: { invoiced: true } };
  const 清零 = await 红冲清零号们(db);
  return { 没开: 开票条件.没开(清零), 已开: 开票条件.已开(清零) };
}
