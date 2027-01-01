"use server";

/** 项目列表勾选批量退回公海（T-1760）：只动项目这一层（P-界面-16）。一个个走单个的 放回项目公海，权限、阶段、已结束、联系方式、额度、留痕、通知都在那边，不另写规则 */
import { 分段查 } from "@/lib/sql-chunk";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能放回公海 } from "@/lib/biz-core/permissions";
import { 在一轮里 } from "@/lib/enterprise/digest-round";
import { 算放回额度 } from "@/lib/enterprise/release-cap";
import { 可选项 } from "@/lib/biz-core/dict";
import { 单条退回预告 } from "@/lib/enterprise/return-judge";
import { 无效项 } from "@/lib/enterprise/return-judge-core";
import { 放回项目公海 } from "@/actions/project-actions";

const 一次最多 = 100;

export type 批量退回结果 =
  | { ok: true; 退了: number; 挂审批: number; 没成: { 原因: string; 个数: number }[] }
  | { ok: false; error: string };

/** 框打开前的预告：退回原因选项；几个会挂待上级审批；勾里有线索要先判断的，选项只问一遍（E-1564） */
export async function 批量项目退回预告(ids: string[]) {
  const me = await requireUser();
  const 们 = [...new Set(ids)].slice(0, 一次最多);
  let 线索判断: string[] | undefined;
  for (const id of 们) {
    线索判断 = (await 单条退回预告(me, id)).线索判断;
    if (线索判断) break;
  }
  // 只数真会退的：已结束、在公海、阶段不对、没权限的提交时本来就被拒，不算进「几个会挂审批」
  const org = await 权限组织();
  const 查 = await 分段查(们, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, ownerId: true, pooledAt: true, phase: true, result: true, awaitAssignAt: true } }));
  const 能退 = 查.filter((p) => !p.result && !p.pooledAt && (p.phase === "线索" || p.phase === "商机") && 能放回公海(me, p, org)).map((p) => p.id);
  return { ...(await 算放回额度(me, 能退.length, "project", 能退)), 线索判断: 线索判断?.filter((x) => x !== 无效项), // 批量不给「无效」：判无效要一条条写原因
    原因选项: await 可选项("recycle") };
}

export async function 批量放回项目公海(ids: string[], 原因?: string | null, 线索判断?: unknown): Promise<批量退回结果> {
  await requireUser();
  const 们 = [...new Set(ids)];
  if (们.length > 一次最多) return { ok: false, error: `一次最多退回公海 ${一次最多} 个，请分批操作（这次选了 ${们.length} 个）` };
  return 在一轮里(async () => {
    let 退了 = 0, 挂审批 = 0;
    const 没成 = new Map<string, number>();
    for (const id of 们) {
      const r = await 放回项目公海(id, 原因, 线索判断);
      if (r.ok) 退了++;
      else if ("待审批" in r && r.待审批) 挂审批++;
      else { const 话 = "error" in r ? String(r.error) : "没退成"; 没成.set(话, (没成.get(话) ?? 0) + 1); }
    }
    return { ok: true as const, 退了, 挂审批, 没成: [...没成].map(([原因, 个数]) => ({ 原因, 个数 })) };
  });
}
