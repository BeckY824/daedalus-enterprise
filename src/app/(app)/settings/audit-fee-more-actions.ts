"use server";

/**
 * 设置 → 操作日志「费用字段改动」翻到页数上限后的「加载更早的」（T-0506）：按截止游标（at / id）再往旧取一批。
 * 谁能看同操作日志页：系统管理员的范围是「全部」（费用改动本就在最近 200 条里整批给，不走这里）= 回空；销售管理只看自己 + 下属，且按「看得到项目金额 + 看得到字段」筛；别人没权限。只读，不记日志。
 */
import { requireUser } from "@/lib/auth";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能进设置 } from "@/lib/biz-core/permissions";
import { 日志范围of } from "@/lib/enterprise/log-scope";
import { 项目口 } from "@/packs/project-steps";
import { 日志认名字 } from "@/lib/biz-core/audit-names";

export type 更早费用日志结果 =
  | { ok: true; 行们: { id: string; at: string; userName: string; action: string; entity: string; summary: string; detail: string | null }[]; 更早: { at: string; id: string } | null }
  | { ok: false; error: string };

const 每批条数 = 50;

export async function 加载更早费用日志Action(截止at: string, 截止id: string): Promise<更早费用日志结果> {
  const me = await requireUser();
  const org = await 权限组织();
  const 范围 = 日志范围of(me, org, 能进设置(me, org));
  if (!范围) return { ok: false, error: "没有权限查看操作日志" };
  const at = new Date(typeof 截止at === "string" ? 截止at : "");
  if (!Number.isFinite(at.getTime()) || typeof 截止id !== "string" || !截止id || 截止id.length > 128) return { ok: false, error: "参数无效，请刷新后再试" };
  if (范围.全部) return { ok: true, 行们: [], 更早: null };
  const r = await 项目口.读可见费用日志页带扫到(me, 范围.人们, 每批条数, { at, id: 截止id });
  if (!r) return { ok: true, 行们: [], 更早: null };
  const 末 = r.行们[r.行们.length - 1];
  return {
    ok: true,
    行们: (await 日志认名字(await 项目口.遮日志底价(me, org, r.行们))).map((l) => ({ id: l.id, at: l.at.toISOString(), userName: l.userName, action: l.action, entity: l.entity, summary: l.summary, detail: l.detail })),
    更早: r.到上限 && r.扫到 ? { at: r.扫到.at.toISOString(), id: r.扫到.id } : 末 && r.行们.length >= 每批条数 ? { at: 末.at.toISOString(), id: 末.id } : null,
  };
}
