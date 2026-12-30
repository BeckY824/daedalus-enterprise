"use server";
/**
 * 设置 → 组织架构：销售教练「带哪些人」（二阶段 6.3，E-1211 / E-1220）的两个写入口：总开关、每位教练的名单。
 * 同 设新建限角色：只有系统管理员（能改后台设置）；写 Setting + 操作日志；写完 忘掉企业版范围()，被设的人变了立刻生效。
 * 判断在 lib/enterprise/coach-scope.ts；总开关默认关，关着时名单存着但不起作用。
 */
import { 包没装 } from "@/lib/packs-off";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 不在了 } from "@/lib/not-there";
import { getSetting, setSetting } from "@/lib/settings";
import { 读组织 } from "@/lib/enterprise/org";
import { 能改后台设置 } from "@/lib/enterprise/permissions";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 教练范围开关key, 教练范围名单key, 解教练范围名单, 是部门项, 部门项前缀, 能加进教练名单 } from "@/lib/enterprise/coach-scope";

type 结果 = { ok: true } | { ok: false; error: string };

async function 能改的人() {
  const me = await requireUser();
  const org = await 读组织();
  return 能改后台设置(me, org) ? { me, org } : null;
}
const 不能改 = { ok: false as const, error: "只有系统管理员能改教练的范围" };

export async function 设教练范围开关(on: boolean): Promise<结果> {
  if (包没装("教练")) return { ok: false as const, error: "这个版本没有开通教练" };
  const who = await 能改的人();
  if (!who) return 不能改;
  try {
    if (typeof on !== "boolean") return { ok: false, error: "开关只能开或关" };
    if ((await getSetting<boolean>(教练范围开关key)) === on) return { ok: true };
    await setSetting(教练范围开关key, on);
    await recordAudit({
      user: who.me, action: "update", entity: "Setting", entityId: 教练范围开关key,
      summary: on ? "打开销售教练范围收窄" : "关掉销售教练范围收窄",
    });
    忘掉企业版范围();
    revalidatePath("/settings");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}

/** 给一位教练设「带哪些人」；ids 空 = 清掉他的名单（开关开着时，名单为空 = 看不到任何人的客户和项目） */
export async function 设教练范围名单(coachId: string, ids: unknown): Promise<结果> {
  if (包没装("教练")) return { ok: false as const, error: "这个版本没有开通教练" };
  const who = await 能改的人();
  if (!who) return 不能改;
  try {
    if (typeof coachId !== "string" || !Array.isArray(ids) || ids.some((x) => typeof x !== "string")) return { ok: false, error: "选的人不对，刷新再试" };
    const { org } = who;
    if (!(org.成员.get(coachId)?.角色们 ?? []).includes("coach")) return { ok: false, error: "这位成员不是销售教练" };
    const 现 = 解教练范围名单(JSON.stringify(await getSetting<unknown>(教练范围名单key)));
    const 旧 = new Set(现.get(coachId) ?? []);
    const 新 = [...new Set((ids as string[]).map((x) => x.trim()).filter((x) => x && x !== coachId))];
    // 只能设在职的人；本来就在名单里的（后来停用了）可以留着
    // 名单里的项：人（在职的）或部门（"dept:<部门id>"，含下级部门；读组织时展开，部门里加减人立刻跟着变）
    // 已停用的账号也能设（E-1220：要看谁就把谁设进来）：不在组织里的人项再查一次库，存在的账号放行（占位账号不算）；按部门设的不自动带停用的人
    const 不在组织的人 = 新.filter((x) => !是部门项(x) && !org.成员.has(x) && !旧.has(x));
    const 在库的 = new Set((await 分段查(不在组织的人, (段) => prisma.user.findMany({ where: { id: { in: 段 }, email: { not: 无负责人占位邮箱 } }, select: { id: true } }))).map((u) => u.id));
    if (新.some((x) => (是部门项(x) ? !org.部门.has(x.slice(部门项前缀.length)) : !org.成员.has(x) && !在库的.has(x)) && !旧.has(x))) return { ok: false, error: "选的人或部门有的已经不在组织里了，刷新再选" };
    // T-0450：新加的人要有销售角色（销售 / 销售管理）：在职的看现在的角色，已停用的看停用前存着的角色（停用又没存角色的也可加）；原来就在名单里的可留；部门项展开时自会只取有销售角色的人
    const 无销售 = (x: string) => !是部门项(x) && !旧.has(x) && !(org.成员.has(x) ? 能加进教练名单(true, org.成员.get(x)!.角色们) : 能加进教练名单(false, org.离职角色?.get(x)));
    if (新.some(无销售)) return { ok: false, error: "只能选有销售角色的人，这位没有销售角色" };
    if (新.length) 现.set(coachId, 新);
    else 现.delete(coachId);
    const 存 = 现.size ? Object.fromEntries(现) : null;
    await setSetting(教练范围名单key, 存);
    const 加 = 新.filter((x) => !旧.has(x));
    const 减 = [...旧].filter((x) => !新.includes(x));
    const 名们 = new Map((await 分段查([coachId, ...加, ...减].filter((x) => !是部门项(x)), (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
    const 话 = (xs: string[]) => xs.map((x) => (是部门项(x) ? `部门「${org.部门.get(x.slice(部门项前缀.length))?.name ?? "已删除"}」` : 名们.get(x) ?? "已删除")).join("、");
    await recordAudit({
      user: who.me, action: "update", entity: "Setting", entityId: 教练范围名单key,
      summary: `改教练「${名们.get(coachId) ?? "已删除"}」带的人（共 ${新.length} 项${加.length ? `；加：${话(加)}` : ""}${减.length ? `；去：${话(减)}` : ""}）`,
      detail: 存,
    });
    忘掉企业版范围();
    revalidatePath("/settings");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}
