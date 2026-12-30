/**
 * 打法审核人名单的读写（设置项 enterprise.playbook.reviewers，T-0670）。谁能审在 playbook-gate.ts 里判；能不能改由动作判。
 */
import { getSetting } from "@/lib/settings";
import { 合着存设置 } from "@/lib/settings-merge-save";
import { recordAudit, type Actor } from "@/lib/audit";
import { 包库 } from "@/lib/pack-db";
import { 在职账号们 } from "@/lib/pack-read/accounts";
import { 把关人键 } from "./playbook-gate";

export type 审核人设置 = { 名单: string[]; 账号们: { id: string; name: string }[] };

export async function 读审核人(): Promise<审核人设置> {
  const 账号们 = await 在职账号们(包库("教练"));
  const 存的 = await getSetting<unknown>(把关人键);
  const 在 = new Set(账号们.map((x) => x.id));
  // 停用的人不给页面：下次保存自然去掉
  return { 名单: Array.isArray(存的) ? [...new Set(存的)].filter((x): x is string => typeof x === "string" && 在.has(x)) : [], 账号们 };
}

/** 原 = 页面打开时拿到的名单。写事务里重读再合：两人同时改，各自加减的都算数，不互相盖 */
export async function 存审核人(me: Actor, 名单: unknown, 原: unknown): Promise<{ ok: true; 名单: string[] } | { ok: false; error: string }> {
  if (!Array.isArray(名单) || !Array.isArray(原)) return { ok: false, error: "请选审核人" };
  const 名 = new Map((await 在职账号们(包库("教练"))).map((x) => [x.id, x.name]));
  const 收好 = (v: unknown) => (Array.isArray(v) ? [...new Set(v)] : []).filter((x): x is string => typeof x === "string" && 名.has(x));
  const r = await 合着存设置<string[]>(把关人键, 收好(名单), 收好(原), {
    读: 收好,
    摊: (v) => Object.fromEntries(v.map((id) => [id, true])),
    收: (合) => Object.keys(合),
    叫: ([id]) => 名.get(id) ?? "审核人",
  });
  if ("error" in r) return { ok: false, error: r.error };
  const 念 = (ids: string[]) => ids.map((x) => 名.get(x)).join("、") || "无";
  await recordAudit({
    user: me, action: "update", entity: "Setting", entityId: 把关人键,
    summary: `打法审核人：${念(r.旧)} → ${念(r.新)}`,
    detail: { 前: { 名单: r.旧 }, 后: { 名单: r.新 } },
  });
  return { ok: true, 名单: r.新 };
}
