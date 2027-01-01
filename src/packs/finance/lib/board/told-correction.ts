/**
 * 告诉过人「办好了」、后来又撤了（回款删了、发票作废了）：把那条收掉，另告诉收到过的人一声（T-1541、T-1543）。
 * 认的是收到过原来那条的人（负责人停用由上级代收的也在内）；自己撤的、停用的、已经打不开这个项目的不发。从不抛
 */
import { 查通知 } from "@/lib/pack-write/notice";
import { 读人员 } from "@/lib/pack-read";
import { 分段查 } from "@/lib/sql-chunk";
import { 包库 } from "@/lib/pack-db";
import { 读组织 } from "@/lib/enterprise/org";
import { notify, type 通知 } from "@/lib/enterprise/notify";
import { 标这些已读 } from "@/lib/enterprise/notice-settle";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 打得开的 } from "@/lib/project/finance-board/visible";

const prisma = 包库("财务");

export async function 告诉收到过的人(原键: string, projectId: string, byId: string, n: 通知): Promise<void> {
  if (!财务板块开着()) return;
  try {
    const 收过 = [...new Set((await 查通知("财务", prisma, { where: { dedupeKey: 原键 }, select: { userId: true } })).map((x) => x.userId))].filter((u) => u !== byId);
    await 标这些已读({ 键: [原键] });
    if (!收过.length) return;
    const 人们 = await 分段查(收过, (段) => 读人员("财务").user.findMany({ where: { id: { in: 段 }, active: true }, select: { id: true, name: true, role: true } }));
    await notify((await 打得开的(await 读组织(), 人们, projectId)).map((u) => u.id), n);
  } catch (e) {
    console.warn("[项目通知] 撤了的那条没告诉到：", e instanceof Error ? e.message : e);
  }
}
