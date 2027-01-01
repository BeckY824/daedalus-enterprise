"use server";
/**
 * 客户页「新建客户 / 编辑 / 新建项目」弹窗要的那两份料（11-15 列表页瘦身）：渠道候选、建档向导数据（项目模式）。
 * 原来每次打开客户列表都跟着首屏一起取、一起传（两份约 18 KB，首屏用不上），改成点开（或展开「新建 ▾」预取）时再取。
 * 只读，取法和原来 page.tsx 里那两样一样（可选渠道()、建档向导数据(me)），谁都能取：原来首屏就给了每个打开客户页的人
 */
import { requireUser } from "@/lib/auth";
import { getBusiness } from "@/lib/business";
import { 可选渠道 } from "@/lib/enterprise/options";
import { 渠道口 } from "@/packs/channel-steps";
import { 我可跨线分出, 我被限在的线 } from "@/lib/enterprise/owner-same-line-new";
import { 权限组织 } from "@/lib/enterprise/org";
import { 接手线成员 } from "@/lib/enterprise/owner-same-line-pick";
import { 建档向导数据 } from "@/app/(app)/projects/new/wizard-data";
import type { 建档数据 } from "@/app/(app)/projects/new/ProjectWizard";

export type 客户页表单料 = { channels: { id: string; name: string; 常用序?: number }[]; 建档: 建档数据 | null };

export async function 取客户页表单料(): Promise<客户页表单料> {
  const me = await requireUser();
  const b = await getBusiness();
  const [channels, 建档] = await Promise.all([可选渠道().then((cs) => 渠道口.带常用(cs, me.id)), b.projectMode ? 建档向导数据(me) : null]);
  return { channels, 建档 };
}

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
