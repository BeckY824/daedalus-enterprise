/**
 * 项目附件改类型（T-0498，服务端）：只在 合同 / 方案 / 验收报告 / 其它 之间改；权限 = 现在能删这份附件的人（认附件父记录 删）；
 * 回款凭证、发票附件（挂着 paymentId / invoiceId）、沟通附件、改价同意截图一律不动；写操作日志。不加库表，只改 Attachment.tag。
 */
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 视图写拦 } from "@/lib/enterprise/view-as";
import { 认附件父记录 } from "@/app/api/attachments/access";
import { 算必填的项目附件分类 } from "@/lib/enterprise/customer-v2";
import { 合同附件后推进 } from "@/lib/project/payment-db";
import { 记这个项目的自动推进 } from "@/lib/project/auto-advance";
import { 对齐验收在 } from "./finance-board/accept-day";
import { 查完再写 } from "@/lib/check-then-write";
import { 分类转类型, 是基础类型, 类型转分类, 改类型不行话, 改价截图不能改类型话 } from "./attach-kind-rules";

type 操作人 = Parameters<typeof recordAudit>[0]["user"] & Parameters<typeof 合同附件后推进>[0];

export async function 改项目附件类型(me: 操作人, attachmentId: string, 新类型: string): Promise<{ ok: true; 变了: boolean; 自动推到?: string[] } | { ok: false; error: string }> {
  await 视图写拦("Attachment.update");
  if (!是基础类型(新类型)) return { ok: false, error: "类型不对" };
  const a = await prisma.attachment.findFirst({ where: { id: String(attachmentId ?? "") } });
  if (!a) return { ok: false, error: "这份附件已经被删了，刷新看看" };
  if (!a.projectId || a.followUpId || a.paymentId || a.invoiceId) return { ok: false, error: 改类型不行话 };
  const 父 = await 认附件父记录(a, a.priceLogId ? true : "删"); // 改价截图谁都删不了，按能不能改认人
  if ("错" in 父) return { ok: false, error: 父.错 };
  // 改价的同意截图（T-1056）改成「合同」等就能顶节点必填。放在认权限后面：没权限的人不告诉他这是什么
  if (a.priceLogId) return { ok: false, error: 改价截图不能改类型话 };
  const 旧 = 分类转类型(a.tag);
  if (旧 === 新类型 && (a.tag ?? "其它") === 类型转分类(新类型)) return { ok: true, 变了: false };
  const 新分类 = 类型转分类(新类型);
  // 条件更新：这一刻它被别处挂上凭证 / 发票了（0 行）就不改
  const 改 = (db = prisma) => db.attachment.updateMany({ where: { id: a.id, paymentId: null, invoiceId: null, followUpId: null, priceLogId: null }, data: { tag: 新分类 } });
  // 改成验收、从验收改走：改类型和应收日对齐同一事务；时刻按这份附件传上来那一刻（T-1056、T-1157）
  const 增 = 新分类 === "验收报告", projectId = a.projectId;
  const 写 = await (增 || a.tag === "验收报告" ? 查完再写(async (tx) => {
    const r = await 改(tx as unknown as typeof prisma);
    if (r.count === 1) await 对齐验收在(tx, projectId, a, 增);
    return r;
  }) : 改());
  if (写.count !== 1) return { ok: false, error: 改类型不行话 };
  await recordAudit({ user: me, action: "update", entity: "Attachment", entityId: a.id, summary: `把${父.叫法}的附件「${a.name}」从「${类型转分类(旧)}」改成「${新分类}」`, detail: { 名字: a.name, 从: 类型转分类(旧), 到: 新分类, projectId: a.projectId } });
  // 合同、方案、验收报告是节点必填之一：改进来的也按必填推一次（和上传同一个口径；推不动 / 没配都不影响改类型）
  const 推进 = 算必填的项目附件分类.includes(新分类) ? await 合同附件后推进(me, a.projectId).catch(() => []) : [];
  if (推进.length) await 记这个项目的自动推进(me, a.projectId, 推进);
  return { ok: true, 变了: true, ...(推进.length ? { 自动推到: 推进 } : {}) };
}
