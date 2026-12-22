/** 设置页「提成比例 · 按人设置」的公式数据（T-0699 U3）。只在服务端用；谁能配由调用方先判（能配每人提成比例），不能配的人一个字都不下发 */
import { prisma } from "@/lib/prisma";
import { getSetting } from "@/lib/settings";
import type { 组织 } from "@/lib/enterprise/org";
import { 提成公式键 } from "./commission";
import { 看到的版本of, 规整存的公式 } from "./commission-formula";
import { 读公式费用项们 } from "./commission-formula-db";
import type { 公式设置 } from "./commission-formula-words";
import { 读费用字段们 } from "./fee-algo";
import { 能看字段 } from "./fee-values";

export async function 读公式设置(人们: readonly { id: string; role: string }[], org: 组织): Promise<公式设置> {
  const [存, 费用们, 字段们] = await Promise.all([getSetting(提成公式键) as Promise<unknown>, 读公式费用项们(prisma), 读费用字段们()]);
  const 全 = 存 && typeof 存 === "object" && !Array.isArray(存) ? (存 as Record<string, unknown>) : {};
  const 启用 = 字段们.filter((f) => f.enabled);
  return {
    按人: Object.fromEntries(人们.flatMap(({ id }) => {
      const 原 = Object.hasOwn(全, id) ? 全[id] : null, 公式 = 规整存的公式(原);
      return 公式 ? [[id, { 公式, 版本: 看到的版本of(原) ?? 0 }]] : [];
    })),
    费用们,
    看不到: Object.fromEntries(人们.flatMap((u) => {
      const 们 = 启用.filter((f) => !能看字段(u, org, f)).map((f) => f.id);
      return 们.length ? [[u.id, 们]] : [];
    })),
  };
}
