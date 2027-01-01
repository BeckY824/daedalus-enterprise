/**
 * 合并框里两家并排的名字打码（T-1099）：每一家的客户名、简称、联系人名按那一家自己认人。
 * 整份只按「留下那家」认的话，自己的客户并同事的客户时，对方名字里的号会照出（实操甲五）。
 */
import type { 合并预览结果 } from "./customer-merge";
import type { 合并申请预览结果 } from "./merge-request";
import { 名字打码器, 名字打过码, 备注打码 } from "@/lib/biz-core/name-mask";

export async function 合并预览打过码(p: 合并预览结果, 留下id: string, 并掉id: string): Promise<合并预览结果> {
  const 打 = await 名字打码器();
  if (!打.要打) return p;
  const 人 = (们: 合并预览结果["联系人们"]["留下"], id: string) => 们.map((c) => ({ ...c, name: 打.名(c.name, id) }));
  // 来源渠道名里也可能带号（T-1200）：两侧各按自己那家打；取早那格跟着它取的是哪一侧
  const 渠道行 = p.并排.find((r) => r.格 === "来源渠道");
  const 打的格 = new Set(["客户名称", "客户简称", "来源渠道"]);
  const 取早 = p.取早 && { ...p.取早, 取: p.取早.取.map((x) => (x.格 === "来源渠道" ? { ...x, 值: 打.名(x.值, x.值 === 渠道行?.并掉 ? 并掉id : 留下id) } : x)) };
  return 名字打过码({
    ...p,
    ...(取早 ? { 取早 } : {}),
    并排: p.并排.map((r) => (打的格.has(r.格) ? { ...r, 留下: 打.名(r.留下, 留下id), 并掉: 打.名(r.并掉, 并掉id) } : r)),
    联系人们: { 留下: 人(p.联系人们.留下, 留下id), 并掉: 人(p.联系人们.并掉, 并掉id) },
    ...(p.号两个都留 ? { 号两个都留: p.号两个都留.map((x) => ({ ...x, 记到: 打.名(x.记到, x.方 === "并掉" ? 并掉id : 留下id) })) } : {}),
  }, 留下id);
}

export async function 申请预览打过码(p: 合并申请预览结果, 留下id: string, 并掉id: string): Promise<合并申请预览结果> {
  return 名字打过码(p.预览 ? { ...p, 预览: await 合并预览打过码(p.预览, 留下id, 并掉id) } : p, 留下id);
}

/** 历史变更里的合并单：标题用的键是「从」「到」，整页打码认不出；认 = 留下那家（项目单 = 这个项目） */
export async function 合并单打过码<T extends { 从: string; 到?: string | null; 被并备注?: string }>(们: T[], 认: string): Promise<T[]> {
  const 打 = await 名字打码器();
  if (!打.要打) return 们;
  return 打.深({ customerId: 认, d: 们.map((x) => ({ ...x, 从: 打.名(x.从, 认), ...(x.到 ? { 到: 打.名(x.到, 认) } : {}), ...(x.被并备注 ? { 被并备注: 备注打码(打, x.被并备注, 认) } : {}) })) }).d;
}
