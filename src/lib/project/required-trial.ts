/**
 * 改必填清单前试算（C-05，只读不写）：按「改完以后」的必填清单，数现在在推的项目里有几个停在改过的节点上、还差必填，保存后会被拦。
 * 只算清单改了的节点（没改的节点拦不拦跟这次保存无关）；只数调用者看得到的项目（带着登录人的范围查，同项目列表）。
 * 「在推」= 没结束、不在线索公海。项目范围（全部 / 开启之后新建的）照 项目按必填走。
 */
import { prisma } from "../prisma";
import { 读必填数据 } from "./db";
import { 已签收物流状态 } from "@/lib/biz-core/dict";
import { 同名们 } from "@/lib/project-core/stage-dict";
import { 必填叫法, 还差, 项目按必填走, 能配必填的节点 } from "@/lib/biz-core/required";
import { 导入项目ids } from "@/lib/project-core/imported-db";
import type { 组织规则 } from "@/lib/project-core/org-rules";

export type 试算节点 = { 节点: string; 数: number };
export type 试算项目 = { id: string; 名: string; 节点: string; 还差: string[] };
export type 试算结果 = { 总数: number; 各节点: 试算节点[]; 前几条: 试算项目[]; 只算了: number | null; /** 只算了时：在推的共多少个 */ 共: number | null };
export type 试算答 = { ok: true; 结果: 试算结果 } | { ok: false; error: string };

/** 最多算多少个项目、名单给多少条 */
export const 试算项目上限 = 3000;
export const 名单条数 = 20;
const 一页 = 200;
const 并发 = 10;

const 同一份 = (a: readonly string[] = [], b: readonly string[] = []) => a.length === b.length && a.every((x, i) => x === b[i]);

/** 清单改了的节点（旧 → 新不一样的，按同名节点合并看） */
export function 改了的节点(旧: 组织规则, 新: 组织规则): string[] {
  return 能配必填的节点.filter((n) => !同一份(旧.节点推进.必填[n], 新.节点推进.必填[n]));
}

/** 新规则 = 改完整份；这里把开关当开着算（试算问的是「配成这样会拦几个」，不管开关现在开没开） */
export async function 试算必填(旧: 组织规则, 新: 组织规则): Promise<试算结果> {
  const 节点们 = 改了的节点(旧, 新);
  const 空: 试算结果 = { 总数: 0, 各节点: [], 前几条: [], 只算了: null, 共: null };
  if (!节点们.length) return 空;
  const 按开 = { ...新, 节点推进: { ...新.节点推进, 开: true } };
  const 库里节点 = [...new Set(节点们.flatMap((n) => 同名们(n)))];
  const 签收 = await 已签收物流状态(prisma);
  const 数 = new Map<string, number>();
  const 前几条: 试算项目[] = [];
  let 总数 = 0, 看了 = 0, 游标: string | undefined;
  while (看了 < 试算项目上限) {
    const 页 = await prisma.project.findMany({
      where: { node: { in: 库里节点 }, result: null, pooledAt: null },
      orderBy: { id: "asc" }, take: 一页, ...(游标 ? { cursor: { id: 游标 }, skip: 1 } : {}),
    });
    if (!页.length) break;
    游标 = 页[页.length - 1].id;
    看了 += 页.length;
    const 导入们 = await 导入项目ids(prisma, 页.filter((p) => p.phase === "订单"));
    for (let i = 0; i < 页.length; i += 并发) {
      const 一批 = await Promise.all(页.slice(i, i + 并发).map(async (p) => {
        if (!项目按必填走(按开, { ...p, 导入的: 导入们.has(p.id) })) return null;
        const 差 = 还差(按开, await 读必填数据(prisma, p, 按开, 签收));
        return 差.length ? { id: p.id, 名: p.name, 节点: 同名们(p.node)[0], 还差: 差.map(必填叫法) } : null;
      }));
      for (const x of 一批) {
        if (!x) continue;
        总数++;
        数.set(x.节点, (数.get(x.节点) ?? 0) + 1);
        if (前几条.length < 名单条数) 前几条.push(x);
      }
    }
    if (页.length < 一页) break;
  }
  // 恰好 3000 个不算截断：看了上限那么多，后面还有没有下一个
  const 在推 = { node: { in: 库里节点 }, result: null, pooledAt: null };
  const 截断 = 看了 >= 试算项目上限 && !!(await prisma.project.findFirst({ where: { ...在推, ...(游标 ? { id: { gt: 游标 } } : {}) }, select: { id: true } }));
  const 共 = 截断 ? await prisma.project.count({ where: 在推 }) : null;
  return {
    总数,
    各节点: 节点们.map((n) => ({ 节点: n, 数: 数.get(同名们(n)[0]) ?? 0 })).filter((x) => x.数 > 0),
    前几条,
    只算了: 截断 ? 看了 : null,
    共,
  };
}
