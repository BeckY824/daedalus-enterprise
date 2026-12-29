/**
 * 装配层第二份登记表（解耦，T-1707）：合并、撤回、重导前各包要拦的检查和要数的钱。和 assembly.ts 分开，是因为那边引飞书卡片等大件。
 * 底座里能引它的只有 tests/block-boundary.test.ts 名单里的文件。登记表同样只许写死的 import 常量。
 */
import { 装着 } from "./installed";
import { 有财务记录 } from "@/lib/project/finance-board/has-records";
import { 钱 } from "@/lib/project/finance-board/merge-money";
import { 发货堵走 } from "@/lib/project/finance-board/shipment-gate";
import { 取消改回拦 } from "@/lib/project/finance-board/cancel-revert";
import { 已开票了, 开票按金额开着 } from "@/lib/project/invoiced-state";
import { 改写已开票列 } from "@/lib/project/proof-db";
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
