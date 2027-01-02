/**
 * 装配层第三份登记表（解耦，T-1713）：站内通知往外推的路。和另两份分开，是因为 notify 被很多文件引。
 * 底座里能引它的只有 tests/block-boundary.test.ts 名单里的文件。登记表只许写死的 import 常量；
 * 各包的函数用到时才取（包一层箭头），加载时不取值。
 */
import { 在用 } from "./installed";
import { prisma } from "@/lib/prisma";
import { 分段写 } from "@/lib/sql-chunk";
import { 推通知们 as 飞书推几条, 推汇总 as 飞书推汇总, 飞书推送开着 } from "@/packs/feishu/lib/feishu-push";
import type { 包名, 外推, 汇总消息 } from "@/lib/pack-slots";

const 外推表: readonly 外推[] = [
  {
    包: "飞书",
    开着: () => 飞书推送开着(),
    推几条: (ids) => 飞书推几条(ids),
    推汇总: (userId, ids, m, 种类) => 飞书推汇总(userId, ids, m, 种类),
  },
];

/** 换表、换装机情况只给测试用 */
type 换 = { 表?: readonly 外推[]; 装?: (包: 包名) => boolean };

/** 装着、没停付费的挨个推，一项出错不挡下一项；一项也没有：这几行记「没推」，不让它们永远停在「待推」。从不抛 */
async function 挨个推(ids: readonly string[], 推: (路: 外推) => Promise<void>, { 表 = 外推表, 装 = 在用 }: 换): Promise<void> {
  if (!ids.length) return;
  const 路们 = 表.filter((x) => 装(x.包));
  if (!路们.length) {
    try {
      const data = { feishuStatus: "没推", feishuError: "飞书推送没开", feishuAt: new Date() };
      await 分段写(ids, (段) => prisma.entNotice.updateMany({ where: { id: { in: 段 }, feishuStatus: "待推" }, data }));
    } catch (e) {
      console.warn("[外推] 没装外推，记「没推」时出错：", e instanceof Error ? e.message : e);
    }
    return;
  }
  for (const 路 of 路们) {
    try {
      await 推(路);
    } catch (e) {
      console.warn(`[外推] ${路.包}没推成：`, e instanceof Error ? e.message : e);
    }
  }
}

export function 推通知们(ids: readonly string[], 换: 换 = {}): Promise<void> {
  return 挨个推(ids, (路) => 路.推几条(ids), 换);
}

export function 推汇总(userId: string, ids: readonly string[], m: 汇总消息, 种类?: string, 换: 换 = {}): Promise<void> {
  return 挨个推(ids, (路) => 路.推汇总(userId, ids, m, 种类), 换);
}

/** 在用的里有一条路开着就算开着 */
export async function 外推开着({ 表 = 外推表, 装 = 在用 }: 换 = {}): Promise<boolean> {
  for (const 路 of 表) if (装(路.包) && (await 路.开着())) return true;
  return false;
}
