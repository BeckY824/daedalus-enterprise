/**
 * 重复咨询遇上正在移交、接手人还没确认的客户（T-1320）：告诉等着确认的接手人「确认接手后跟进」；
 * 转让抄原负责人，离职交接抄发起交接的人（原负责人已停用）。录入人自己在里面就不发给他。
 * 只发通知，这条咨询怎么走、录入人看到哪句都不变。确认 / 拒绝 / 撤回之后不走这里。
 */
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { 看全部, 照限定 } from "@/lib/team-scope";
import { 客户编号文字, 短号 } from "@/lib/customer-no";
import { notify } from "./notify";
import { 稳 } from "./notice-sources";
import { 通知里的客户名 } from "@/lib/biz-core/notice-mask";
import { 待确认, 读ids, 离职盖住的客户 } from "@/lib/biz-core/handover-db";
import { 待我接手链接 } from "./handover-link";

/** 这位现在看不看得到这位客户（同上，按他的身份查一遍；查不成按看不到算） */
async function 看得到这位客户(userId: string, customerId: string): Promise<boolean> {
  try {
    const { 以谁的身份 } = await import("@/lib/biz-core/visibility");
    return !!(await 照限定(() => 以谁的身份(userId, () => prisma.customer.findFirst({ where: { id: customerId }, select: { id: true } }))));
  } catch (e) {
    console.warn("[通知] 客户可见没判成，按看不到写：", e instanceof Error ? e.message : e);
    return false;
  }
}

export async function 告诉等确认的接手人(我: { id: string; name: string }, customerId: string, 现在: Date, 这条: readonly (string | null | undefined)[]): Promise<void> {
  await 稳("重复咨询告诉接手人", async () => {
    const c = await 看全部(() => prisma.customer.findUnique({ where: { id: customerId }, select: { id: true, name: true, shortName: true, customerNo: true, salesOwnerId: true } }));
    if (!c) return;
    const 行们 = await 看全部(() => prisma.entHandover.findMany({ where: { status: 待确认, OR: [{ kind: "转让" }, { kind: "离职", fromUserId: c.salesOwnerId ?? "" }] } }));
    const 中 = 行们.filter((h) => (h.kind === "转让" ? 读ids(h.customerIds).includes(c.id) : (离职盖住的客户(h)?.has(c.id) ?? true)));
    // 同一条咨询当天存几次只记一回
    const 指纹 = createHash("sha1").update(JSON.stringify(这条.map((x) => x?.trim() ?? ""))).digest("hex").slice(0, 12);
    for (const h of 中) {
      const 接手 = await prisma.user.findUnique({ where: { id: h.toUserId }, select: { name: true } });
      for (const 收 of new Set([h.toUserId, h.kind === "转让" ? h.fromUserId : h.byUserId])) {
        if (收 === 我.id) continue;
        // 收的人现在看不到这位客户（接手人确认前多半看不到）：只写客户编号；沟通原文一律不带（通知会推飞书）
        const 看得到 = await 看得到这位客户(收, c.id);
        const 叫 = 看得到 ? 通知里的客户名(c) : `客户 ${客户编号文字(c.customerNo) ?? 短号(c.id)}`;
        await notify([收], {
          kind: "重复咨询",
          title: `有新咨询，确认接手后跟进：${叫}`,
          body: `${收 === h.toUserId ? "" : `接手人 ${接手?.name ?? ""} 还没确认；`}录入人：${我.name}；原文找录入人看`,
          // 「确认接手」只在客户列表的交接条里，客户页上没有：接手人看得到客户也送到那里
          link: 收 === h.toUserId ? 待我接手链接 : 看得到 ? `/customers/${c.id}` : "/customers",
          key: `repeat-handover:${h.id}:${c.id}:${我.id}:${现在.toISOString().slice(0, 10)}:${指纹}`,
        });
      }
    }
  });
}
