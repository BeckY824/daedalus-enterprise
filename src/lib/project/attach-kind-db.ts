/**
 * 项目附件改类型（T-0498，服务端）：只在 合同 / 方案 / 验收报告 / 其它 之间改；权限 = 现在能删这份附件的人（认附件父记录 删）；
 * 回款凭证、发票附件（挂着 paymentId / invoiceId）、沟通附件一律不动；写操作日志。不加库表，只改 Attachment.tag。
 */
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 视图写拦 } from "@/lib/enterprise/view-as";
import { 认附件父记录 } from "@/app/api/attachments/access";
import { 算必填的项目附件分类 } from "@/lib/enterprise/customer-v2";
import { 合同附件后推进 } from "@/lib/project/payment-db";
import { 记这个项目的自动推进 } from "@/lib/project/auto-advance";
import { 分类转类型, 是基础类型, 类型转分类, 改类型不行话 } from "./attach-kind-rules";

type 操作人 = { id: string; name?: string | null; role?: string | null };

export async function 改项目附件类型(me: 操作人, attachmentId: string, 新类型: string): Promise<{ ok: true; 变了: boolean; 自动推到?: string[] } | { ok: false; error: string }> {
  await 视图写拦("Attachment.update");
  if (!是基础类型(新类型)) return { ok: false, error: "类型不对" };
  const a = await prisma.attachment.findFirst({ where: { id: String(attachmentId ?? "") } });
  if (!a) return { ok: false, error: "这个附件已经不在了，刷新看看" };
  if (!a.projectId || a.followUpId || a.paymentId || a.invoiceId) return { ok: false, error: 改类型不行话 };
  const 父 = await 认附件父记录(a, "删");
  if ("错" in 父) return { ok: false, error: 父.错 };
  const 旧 = 分类转类型(a.tag);
  if (旧 === 新类型 && (a.tag ?? "其它") === 类型转分类(新类型)) return { ok: true, 变了: false };
  const 新分类 = 类型转分类(新类型);
  // 条件更新：这一刻它被别处挂上凭证 / 发票了（0 行）就不改
  const 写 = await prisma.attachment.updateMany({ where: { id: a.id, paymentId: null, invoiceId: null, followUpId: null }, data: { tag: 新分类 } });
  if (写.count !== 1) return { ok: false, error: 改类型不行话 };
  await recordAudit({ user: me, action: "update", entity: "Attachment", entityId: a.id, summary: `把${父.叫法}的附件「${a.name}」从「${类型转分类(旧)}」改成「${新分类}」`, detail: { 名字: a.name, 从: 类型转分类(旧), 到: 新分类, projectId: a.projectId } });
  // 合同、方案、验收报告是节点必填之一：改进来的也按必填推一次（和上传同一个口径；推不动 / 没配都不影响改类型）
  const 推进 = 算必填的项目附件分类.includes(新分类) ? await 合同附件后推进(me as Parameters<typeof 合同附件后推进>[0], a.projectId).catch(() => []) : [];
  if (推进.length) await 记这个项目的自动推进(me as Parameters<typeof 记这个项目的自动推进>[0], a.projectId, 推进);
  return { ok: true, 变了: true, ...(推进.length ? { 自动推到: 推进 } : {}) };
}
