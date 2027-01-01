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
import { 读组织 } from "@/lib/enterprise/org";
import { 能改后台设置 } from "@/lib/enterprise/permissions";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 挪动清单of, 挪动潜客培育, 挪动理由, type 挪动清单 } from "@/lib/project/nurture-hide-move";
import { 看全部 } from "@/lib/team-scope";
import { 不在了 } from "@/lib/not-there";
import { 分段查 } from "@/lib/sql-chunk";

const 不给 = { ok: false as const, error: "只有总管理能处理隐藏潜客培育" };

export async function 读挪动清单(): Promise<{ ok: true; 清单: 挪动清单; 开着: boolean; 姓名们: Record<string, string> } | { ok: false; error: string }> {
  const me = await requireUser();
  try {
    const org = await 读组织();
    if (!org || !能改后台设置(me, org)) return 不给;
    const [清单, 规则] = await Promise.all([看全部(() => 挪动清单of(prisma)), 生效组织规则()]);
    // 负责人 id 换成姓名给界面显示（只取清单里出现的人）
    const 人们 = await 分段查([...new Set(清单.项目们.map((p) => p.负责人).filter(Boolean))], (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }));
    return { ok: true, 清单, 开着: 规则.阶段.隐藏潜客培育 === true, 姓名们: Object.fromEntries(人们.map((u) => [u.id, u.name])) };
  } catch (e) {
    return 不在了(e);
  }
}

export async function 确认挪动潜客培育(确认个数: number, 确认指纹: string): Promise<{ ok: true; 挪了: number; 转了计划: number } | { ok: false; error: string }> {
  const me = await requireUser();
  try {
    const org = await 读组织();
    if (!org || !能改后台设置(me, org)) return 不给;
    if (!Number.isInteger(确认个数) || 确认个数 < 0) return { ok: false, error: "个数不对，刷新清单再确认" };
    if ((await 生效组织规则()).阶段.隐藏潜客培育 !== true) return { ok: false, error: "先打开「隐藏潜客培育」开关，再确认挪动" };
    if (typeof 确认指纹 !== "string" || !确认指纹) return { ok: false, error: "清单指纹缺失，刷新清单再确认" };
    // 审计和挪动在同一个事务里：审计写不进 = 整笔回滚、错误报出来，不吞（recordAudit 是旁路吞错的，这里不用）
    const r = await 看全部(() => prisma.$transaction(async (tx) => {
      const 挪 = await 挪动潜客培育(tx, me.id, 确认个数, 确认指纹);
      if (挪.ok && 挪.挪了.length) {
        await tx.auditLog.create({
          data: {
            userId: me.id, userName: me.name, action: "update", entity: "Setting", entityId: "nurtureHideMove",
            summary: `隐藏潜客培育：挪动 ${挪.挪了.length} 个项目到线索验证，${挪.转了计划} 条自动培育计划转为普通跟进计划`,
            detail: JSON.stringify({ 理由: 挪动理由, 项目号: 挪.挪了, 转为普通计划: 挪.转了计划 }),
          },
        });
      }
      return 挪;
    }, { timeout: 60_000 }));
    if (!r.ok) return { ok: false, error: `清单已变（现在 ${r.现有} 个，你确认的是 ${确认个数} 个，或名单不一样），一个都没挪，刷新清单再确认` };
    revalidatePath("/settings");
    revalidatePath("/customers");
    return { ok: true, 挪了: r.挪了.length, 转了计划: r.转了计划 };
  } catch (e) {
    return 不在了(e);
  }
}
