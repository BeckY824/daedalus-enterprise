"use server";

/**
 * 设置 →「列表默认显示列」（1214A，T-0171 第 2 条）：系统管理员按列表、按业务角色（或全员）设默认显示哪几列。
 * 只许能改后台设置的系统管理员写（只读管理员、勾了「不管设置」的、别的角色一律拒）；列名服务端对着目录逐个校验，不认识的整份拒掉；
 * 存现有设置表（Setting enterprise.list_default_cols，不加迁移）；每次写留一条操作日志，摘要说改了哪个列表、哪一套。
 * 存的是整份：交来的 = 之后的样子；某个列表 / 角色的一套是空 = 删掉那一套（回到「没设」）。
 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 不在了 } from "@/lib/not-there";
import { getSetting, setSetting } from "@/lib/settings";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能改后台设置 } from "@/lib/enterprise/permissions";
import { 角色名 } from "@/lib/sync/dept-policy";
import { 列表默认列key, 列表目录, 读列表默认列, 校验列表默认列, type 范围 } from "@/lib/enterprise/list-cols-table";

type 结果 = { ok: true } | { ok: false; error: string };

const 范围名 = (r: 范围) => (r === "all" ? "全员" : 角色名[r]);

export async function 设列表默认列(配置: unknown): Promise<结果> {
  const me = await requireUser();
  try {
    if (!能改后台设置(me, await 权限组织())) return { ok: false, error: "只有系统管理员能改列表的默认显示列" };
    const 验 = 校验列表默认列(配置);
    if (!验.ok) return { ok: false, error: 验.error };
    const 旧 = 读列表默认列(await getSetting<unknown>(列表默认列key));
    const 说: string[] = [];
    for (const id of Object.keys(列表目录)) {
      for (const r of ["all", ...Object.keys(角色名)] as 范围[]) {
        const a = 旧[id]?.[r]?.join(",") ?? "";
        const b = 验.配置[id]?.[r]?.join(",") ?? "";
        if (a !== b) 说.push(`${列表目录[id].名}·${范围名(r)}：${b ? `${验.配置[id]![r]!.length} 列` : "清掉"}`);
      }
    }
    if (!说.length) return { ok: true };
    await setSetting(列表默认列key, 验.配置);
    await recordAudit({
      user: me, action: "update", entity: "Setting", entityId: 列表默认列key,
      summary: `改列表默认显示列（${说.join("；")}）`, detail: 验.配置,
    });
    revalidatePath("/settings");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}
