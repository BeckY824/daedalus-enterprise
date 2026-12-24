"use server";
/**
 * 设置 →「开关总览」里「首页粘贴聊天」四个开关的写入口（E-1084）。同 设待认领提醒 一道门：只有系统管理员（能改后台设置）。
 * 库里是能力开关键 enterprise.cap.home-paste-*（写能力开关，本进程缓存立刻换上），写完记操作日志（摘要「打开 / 关掉」打头）。
 * 读法各自不同（和第一步、第二步的代码一致）：直写、写前确认没设 = 关；自动填入、自动推进没设 = 开，显式 false 才关。
 * 所以这里一律写显式的 true / false，不删键：默认开的两项关掉写 false，再打开写 true，都不会被读成误关。
 */
import { 记启用时间 } from "@/lib/project/finance-board/settings";
import { prisma } from "@/lib/prisma";
import { 财务板块库里开着 } from "@/lib/project/finance-board/switch";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 不在了 } from "@/lib/not-there";
import { 读组织 } from "@/lib/enterprise/org";
import { 能改后台设置 } from "@/lib/enterprise/permissions";
import { 读库能力开关, 写能力开关, 能力键前缀 } from "@/lib/capability-store";
import { 粘贴开关们, 粘贴开关值of, type 粘贴开关键 } from "@/lib/enterprise/paste-switches";

type 结果 = { ok: true } | { ok: false; error: string };

export async function 设粘贴开关(k: 粘贴开关键, on: boolean): Promise<结果> {
  const me = await requireUser();
  try {
    const org = await 读组织();
    if (!能改后台设置(me, org)) return { ok: false, error: "只有系统管理员能改这个开关" };
    if (typeof on !== "boolean") return { ok: false, error: "开关只能开或关" };
    const 项 = 粘贴开关们.find((x) => x.k === k);
    if (!项) return { ok: false, error: "没有这个开关" };
    // 直接读库，不看进程缓存（最多滞后 3 秒）
    const 现 = 粘贴开关值of(项.k, await 读库能力开关());
    // 默认开的两项：库里没设时显示的是开，点「打开」不用写
    if (现 === on) return { ok: true };
    await 写能力开关(项.键, on);
    // 财务管理、财务板块两个都开着才算启用，只记第一次（T-1056）
    if (on && (项.k === "finance_board" || 项.k === "finance_mgmt") && (await 财务板块库里开着(prisma))) await 记启用时间();
    await recordAudit({
      user: me, action: "update", entity: "Setting", entityId: 能力键前缀 + 项.键,
      summary: `${on ? "打开" : "关掉"}${项.名}`,
    });
    revalidatePath("/settings");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}
