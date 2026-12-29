/** 项目推进卡上要服务端先算好带进去的提示（project-tools.ts 出 project_node 卡用） */
import { prisma } from "../prisma";
import { 算判无效预告 } from "../project/lead-verify-terminate";
import { 结清会清取消金额 } from "../project/finance-board/cancel-revert";
import { 取消前没发批数, 取消要财务确认 } from "../project/finance-board/cancel-pending";
import { 财务板块开着 } from "../project/finance-board/switch";
import { 取消类别 } from "../project/finance-board/states";

type 一条 = { p: Parameters<typeof 算判无效预告>[0] & { id: string; result: string | null }; 认: { ok: true; 到: { result?: string | null } } | { ok: false } };

export async function 推进卡提示(能: readonly 一条[], 类行: readonly { id: string; name: string }[]) {
  // 判无效的预告：服务端按 改送市场复核 同一套判法算好带进卡（市场成员负责 / 待分配 / 仅记录用 = 照旧直接结束），前端不另判
  const 预告of = new Map<string, string | null | undefined>();
  for (const x of 能) if (x.认.ok && x.认.到.result === "线索流失") 预告of.set(x.p.id, await 算判无效预告(x.p));
  // 取消过的单改回进程 / 改别的结局：和项目页同一个条件（actions.ts 看板推进预检）
  const 清额 = new Set<string>();
  for (const x of 能) if (x.认.ok && (x.p.result === "异常状态" || x.p.result === "丢单") && x.认.到.result !== x.p.result && await 结清会清取消金额(prisma, x.p.id)) 清额.add(x.p.id);
  // 进异常状态、要财务确认留下多少的：和项目页终止框同一个判断
  const 待核 = new Set<string>();
  for (const x of 能) if (财务板块开着() && x.认.ok && x.认.到.result === "异常状态" && await 取消要财务确认(x.p.id)) 待核.add(x.p.id);
  // 还有没发出的货：同一个框里那句「还有 N 批没发出」
  const 没发 = new Map<string, number>();
  for (const x of 能) if (x.认.ok && x.认.到.result === "异常状态") 没发.set(x.p.id, await 取消前没发批数(x.p.id));
  const 待核类 = 类行.filter((c) => 取消类别.includes(c.id)).map((c) => c.name);
  return {
    // 清取消金额 每个候选都写明真假：卡上换一个候选时盖掉上一个的
    财务: (id: string) => ({ 清取消金额: 清额.has(id), 留下待核类别: 待核.has(id) ? 待核类 : [], 叫停类别: 没发.get(id) ? 待核类 : [], 叫停批数: 没发.get(id) ?? 0 }),
    预告: (id: string) => (预告of.has(id) ? { 判无效预告: 预告of.get(id) } : {}),
  };
}
