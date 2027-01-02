"use server";
import { requireUser } from "@/lib/auth";
import { 我可跨线分出, 我被限在的线 } from "@/lib/enterprise/owner-same-line-new";
import { 权限组织 } from "@/lib/biz-core/org";
import { 接手线成员 } from "@/lib/enterprise/owner-same-line-pick";

/**
 * 新建 / 改业务线的下拉要不要把别线置灰（1212A-70，E-1246-回）：受线管的人（销售、销售管理、条线总管理）返回他自己的线，其余 null。
 * 市场 = 市场成员：新建时会分出去的能选另一条线，只有留在自己名下才置灰（E-1535）；改线照旧置灰。
 * 只读，谁都能取（只回自己的）；服务端各新建 / 改线入口仍然各自拦，这里只管界面别让人白选
 */
export async function 取我的线锁(): Promise<{ 线: "内贸" | "外贸"; 市场: boolean } | null> {
  const me = await requireUser();
  const 线 = await 我被限在的线(me.id);
  return 线 && { 线, 市场: await 我可跨线分出(me.id) };
}

/** 新建时负责人下拉按所选业务线筛要的名单（T-0605）：每条线能接的人（同服务端 新建跨线问题 那把尺）。只读、只回 id；不是企业版 = null */
export async function 取业务线成员(): Promise<{ 内贸: string[]; 外贸: string[] } | null> {
  await requireUser();
  const org = await 权限组织();
  return org && { 内贸: 接手线成员(org, "内贸"), 外贸: 接手线成员(org, "外贸") };
}
