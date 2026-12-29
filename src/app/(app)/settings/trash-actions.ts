"use server";
/**
 * 企业版回收站（设置 → 回收站，P9 2026-10-29）：看、恢复、彻底删除。
 * 谁能做、连带规矩都在 lib/enterprise/soft-delete.ts；这里先过权限门再看参数，然后留痕、刷新页面
 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { 不在了 } from "@/lib/not-there";
import { 能力 } from "@/lib/capability";
import { 恢复到停用负责人通知 } from "@/lib/enterprise/notice-sources";
import { 恢复回来通知 } from "@/lib/enterprise/notice-restored";
import { 发待分配提醒 } from "@/lib/enterprise/lead-full-notice";
import { 权限组织 } from "@/lib/enterprise/org";
import { 恢复后下一步空着 } from "@/lib/enterprise/follow-next-step";
import { 全称或显名, 显名列 } from "@/lib/enterprise/customer-title"; import { 名字打过码 } from "@/lib/enterprise/name-mask";
import {
  回收站列表, 恢复, 彻底删除, 能管回收站, 能彻底删除, 回收站叫法, 软删表,
  type 回收站条目, type 软删表名,
} from "@/lib/enterprise/soft-delete";

const 没开 = { ok: false as const, error: "回收站已关闭" };
const 是表 = (t: unknown): t is 软删表名 => (软删表 as readonly unknown[]).includes(t);

function 刷新() {
  for (const p of ["/customers", "/contacts", "/projects", "/settings"]) revalidatePath(p);
}

export async function 回收站列表动作(): Promise<{ ok: true; 条目: 回收站条目[]; 能彻底删除: boolean } | { ok: false; error: string }> {
  const me = await requireUser();
  if (!能力("recycle-bin")) return 没开;
  if (!(await 能管回收站(me))) return { ok: false, error: "只有系统管理员或回收站副手能看回收站" };
  return { ok: true, 条目: await 名字打过码(await 回收站列表(me)), 能彻底删除: await 能彻底删除(me) };
}

export async function 恢复回收站(t: 软删表名, id: string) {
  try {
    const me = await requireUser();
    if (!能力("recycle-bin")) return 没开;
    if (!(await 能管回收站(me))) return { ok: false as const, error: "只有系统管理员或回收站副手能恢复" };
    if (!是表(t) || typeof id !== "string" || !id) return { ok: false as const, error: "要恢复哪一条？刷新看看" };
    const r = await 恢复(me, t, id);
    if (!r.ok) return r;
    const 名 = await 名字(t, id);
    await recordAudit({
      user: me, action: "restore", entity: t, entityId: id,
      summary: `从回收站恢复${回收站叫法[t]}「${名}」${r.连带 ? `（连同 ${r.连带} 条一起）` : ""}${r.停用负责人?.进了公海 ? "，原负责人已停用，放进了客户公海" : ""}${r.留原负责人 ? `；${r.留原负责人}` : ""}`,
    });
    // P-删-06：原负责人已停用，进了客户公海 / 例外留在他名下，告诉他的直属上级（没有就系统管理员）
    if (r.停用负责人) await 恢复到停用负责人通知(me, [{ id, ...r.停用负责人 }]);
    if (t === "Customer" || t === "Project") await 恢复回来通知(me, t, id, !!r.换了负责人, r.回来的项目);
    刷新();
    // 恢复进了待分配（原负责人已停用 + 别线 + 线索阶段，1212A-70i）：提醒能分配的人，走现有「待分配」提醒，不另造
    if (r.进了待分配 && t === "Project") {
      const org = await 权限组织();
      const 名 = await 名字(t, id);
      if (org) await 发待分配提醒(org, [{ id, 名 }], me.name, r.留原负责人 ?? "").catch((e) => console.error("[待分配提醒] 没发出去", e));
    }
    const 说明 = [r.留原负责人, r.录音话, t === "FollowUp" && (await 恢复后下一步空着(id).catch((e) => { console.error("[恢复沟通] 查下一步没成", e); return false; })) ? "项目的下一步没有带回，请重新填" : null].filter(Boolean).join("；");
    return { ok: true as const, 连带: r.连带, ...(说明 ? { 说明 } : {}) };
  } catch (e) { return 不在了(e); }
}

export async function 彻底删除回收站(t: 软删表名, id: string) {
  try {
    const me = await requireUser();
    if (!能力("recycle-bin")) return 没开;
    if (!(await 能彻底删除(me))) return { ok: false as const, error: "只有系统管理员能彻底删除" };
    if (!是表(t) || typeof id !== "string" || !id) return { ok: false as const, error: "要删哪一条？刷新看看" };
    const r = await 彻底删除(me, t, id);
    if (!r.ok) return r;
    await recordAudit({ user: me, action: "purge", entity: t, entityId: id, summary: `从回收站彻底删除${回收站叫法[t]}「${r.name}」` });
    刷新();
    return { ok: true as const };
  } catch (e) { return 不在了(e); }
}

/** 恢复完了取名字留痕（这会儿已经不在回收站里，平常的库就读得到） */
async function 名字(t: 软删表名, id: string): Promise<string> {
  if (t === "FollowUp") {
    const f = await prisma.followUp.findUnique({ where: { id }, select: { title: true, content: true } });
    return (f?.title || f?.content || "（没写内容）").slice(0, 40);
  }
  // 客户全称选填（11-19）：留痕里客户叫 全称或显名（有全称照旧写全称，空着兜简称 → 客户编号），不出「」
  if (t === "Customer") {
    const c = await prisma.customer.findUnique({ where: { id }, select: 显名列 });
    return c ? 全称或显名(c) : "";
  }
  const m = { Project: prisma.project, Contact: prisma.contact }[t] as unknown as {
    findUnique(a: unknown): Promise<{ name: string } | null>;
  };
  return (await m.findUnique({ where: { id }, select: { name: true } }))?.name ?? "";
}
