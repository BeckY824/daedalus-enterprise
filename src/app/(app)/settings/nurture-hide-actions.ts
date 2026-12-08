"use server";
/**
 * 设置 →「隐藏潜客培育」的两个动作（M-节点-12 ③，Even E-789 四：要开之前先发清单）：
 *   读挪动清单()        —— 只读，「将挪动 N 个项目」；开关开没开都能看（开之前就要先看）
 *   确认挪动潜客培育(n) —— 开关已打开、你确认的个数和现算的一致，才一次性挪到线索验证并留痕；重复点只挪还停在潜客培育的
 * 都只有总管理（能改后台设置）。打开开关本身不挪任何项目。
 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 读组织 } from "@/lib/enterprise/org";
import { 能改后台设置 } from "@/lib/enterprise/permissions";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 挪动清单of, 挪动潜客培育, 挪动理由, type 挪动清单 } from "@/lib/project/nurture-hide-move";
import { 看全部 } from "@/lib/team-scope";
import { 不在了 } from "@/lib/not-there";

const 不给 = { ok: false as const, error: "只有总管理能处理隐藏潜客培育" };

export async function 读挪动清单(): Promise<{ ok: true; 清单: 挪动清单; 开着: boolean } | { ok: false; error: string }> {
  const me = await requireUser();
  try {
    const org = await 读组织();
    if (!org || !能改后台设置(me, org)) return 不给;
    const [清单, 规则] = await Promise.all([看全部(() => 挪动清单of(prisma)), 生效组织规则()]);
    return { ok: true, 清单, 开着: 规则.阶段.隐藏潜客培育 === true };
  } catch (e) {
    return 不在了(e);
  }
}

export async function 确认挪动潜客培育(确认个数: number): Promise<{ ok: true; 挪了: number } | { ok: false; error: string }> {
  const me = await requireUser();
  try {
    const org = await 读组织();
    if (!org || !能改后台设置(me, org)) return 不给;
    if (!Number.isInteger(确认个数) || 确认个数 < 0) return { ok: false, error: "个数不对，刷新清单再确认" };
    if ((await 生效组织规则()).阶段.隐藏潜客培育 !== true) return { ok: false, error: "先打开「隐藏潜客培育」开关，再确认挪动" };
    const r = await 看全部(() => prisma.$transaction((tx) => 挪动潜客培育(tx, me.id, 确认个数), { timeout: 60_000 }));
    if (!r.ok) return { ok: false, error: `清单已变：现在是 ${r.现有} 个，你确认的是 ${确认个数} 个，刷新清单再确认` };
    if (r.挪了.length) {
      await recordAudit({
        user: me, action: "update", entity: "Setting", entityId: "nurtureHideMove",
        summary: `隐藏潜客培育：挪动 ${r.挪了.length} 个项目到线索验证`, detail: { 理由: 挪动理由, 项目号: r.挪了 },
      });
    }
    revalidatePath("/settings");
    revalidatePath("/customers");
    return { ok: true, 挪了: r.挪了.length };
  } catch (e) {
    return 不在了(e);
  }
}
