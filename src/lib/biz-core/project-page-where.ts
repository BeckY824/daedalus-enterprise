/**
 * /projects/<id> 打开前的去向判断：项目页、客户页、首页 AI、审核卡共用（解耦第三十八段从 app/(app)/projects/[id]/load.ts、market-redirect.ts 原样搬来，T-1798）
 */
import { prisma } from "@/lib/prisma";
import type { SessionUser } from "@/lib/auth";
import { 看得到的客户 } from "@/lib/biz-core/visible-customers";
import { 有规矩 } from "@/lib/house-rules";
import { 权限组织 } from "@/lib/biz-core/org";
import { 创建人只读看, 能看项目, 权限项目选, type 权限项目 } from "@/lib/biz-core/permissions";
import { 创建人算市场成员 } from "@/lib/biz-core/creator-market";
import { 回避豁免, 回避下靠创建人豁免, 项目回避人含老数据 } from "@/lib/biz-core/pool-owner";
import { 原负责人回避 } from "@/lib/project-core/pool-owner";
import { 单名打过码 } from "@/lib/biz-core/name-mask";
import { 市场进不了详情, 读市场并入项目, 读本人并入项目, 读离职交接自, 读市场停用建 } from "@/lib/biz-core/market-view-db";
import { 读市场身份 } from "@/lib/biz-core/market-detail-db";
import { 离职交接走了 } from "@/lib/biz-core/offboard-scope";
import { 读市场成员们 } from "@/lib/biz-core/market-members-db";
import { 部门市场无市场角色, 部门市场无市场角色该转向 } from "@/lib/biz-core/market-view";
import { 别线公海只读, 别线公海项目只给名 } from "@/lib/biz-core/pool-line-view";
import { 仅项目可见 } from "@/lib/biz-core/project-only-customers";
import { 客户页项目地址 } from "@/lib/biz-core/customer-detail-link";

/** 被挡在详情外、转去客户页那一行（P-界面-11）：搜项目名、高亮 */

/**
 * 市场角色已分出去的那条（11-04 P-看-06）：列表里真有这一行的转回客户页（11-12 X-107，原来是项目页）高亮，别的 404；不是这种情况给 null。读项目详情 和 项目页去向 共用。
 * 按部门认的市场成员、没有市场角色的（P-看-17，用户 11-24；X-165 扩到兼销售 / 销管 / 项目组员等）：市场视角不认他，列表照 P-看-05 有自己建的、已分给别人的那几行，
 * 详情 能看项目 只认业务角色、不过的——同样转到这一行，不落 404（兼销管按下属口径能进的照常进）（客户页带 hl 时给他画同一套项目页，customers/page.tsx）
 */
export async function 市场去向(me: SessionUser, p: 权限项目 & { id: string; name: string; ownerId: string; creatorId: string; pooledAt: Date | null }, 已加入: string[]): Promise<{ 种: "无" } | { 种: "转向"; 到: string } | null> {
  if (!有规矩("项目")) return null;
  if (!(await 市场进不了详情(me.id, p.id, { ownerId: p.ownerId, pooledAt: p.pooledAt, creatorId: p.creatorId, 已加入 }))) {
    // 先按项目本身筛（自己建的、分给别人、没进组、不在公海，同 部门市场无市场角色该转向 前半），绝大多数打开不多读市场成员设置
    // 自己建的项目被合并走后留下的那个（并入名单里）也算自己建的，点进去同样转回列表那行
    if (p.ownerId && p.ownerId !== me.id && !p.pooledAt && !已加入.includes(me.id)) {
      const org = await 权限组织();
      const 成员集 = org ? await 读市场成员们(org) : null;
      if (org && 成员集 && 部门市场无市场角色(org, me.id, 成员集)) {
        const 并入 = p.creatorId === me.id ? [] : await 读本人并入项目(me.id);
        if (部门市场无市场角色该转向(org, me.id, 成员集, { ...p, 已加入 }, 并入) && !能看项目(me, { ...p, 已加入 }, org)) return { 种: "转向", 到: await 市场转向地址(me, p) };
      }
    }
    return null;
  }
  const 身份 = await 读市场身份(me.id);
  const 圈 = 身份?.圈 ?? [];
  // 停用直属下级建的、没离职交接走的（T-0565 审后①）：和在职直属建的同口径（只看进度、点开转向客户页），不能落到「无」= 点开 404
  const 停用建的 = (await 读市场停用建(me.id)).includes(p.creatorId) && !离职交接走了(p.creatorId, await 读离职交接自(身份?.org ?? null, me.id, p));
  // P-界面-11：落点从项目页换到客户页（X-107：市场角色左栏只有「客户」，客户页就是他们原来的项目页），同样搜项目名、高亮那一行
  if (p.ownerId && (圈.includes(p.creatorId) || 停用建的 || (await 读市场并入项目(me.id)).includes(p.id))) return { 种: "转向", 到: await 市场转向地址(me, p) };
  return { 种: "无" };
}

/**
 * /projects/<id> 先走的轻判断（11-12 第 2 批审查 #3）：只取决定跳不跳要的几个字段，不读整份详情。
 * 口径和 读项目详情 + 页面那条跳转一一对上：找不到 / 市场挡 / 能看项目不过 / 公海回避 = 无；市场列表里有 = 转向；
 * 看得到客户（= 露 且 客户入口 详情）= 跳客户页项目页签；看不到客户的（只读卡、只露名字）= 留在项目页读整份
 */
export async function 项目页去向(me: SessionUser, id: string): Promise<{ 种: "无" } | { 种: "转向"; 到: string } | { 种: "客户页"; 到: string } | { 种: "留" }> {
  if (!有规矩("项目")) return { 种: "留" };
  const p = await prisma.project.findUnique({
    where: { id },
    // 能看项目 要的列同一份（权限项目选，含待分配本线放开 P-转-42 那几格）
    select: { id: true, name: true, customerId: true, ...权限项目选 },
  });
  if (!p) return { 种: "无" };
  const 已加入 = p.members.map((m) => m.userId);
  const 市场 = await 市场去向(me, p, 已加入);
  if (市场) return 市场;
  const 组织 = await 权限组织();
  if (!能看项目(me, { ...p, 已加入, 离职交接自: await 读离职交接自(组织, me.id, p) }, 组织)) return { 种: "无" };
  // 只靠创建人才进得来的（E-846）：留在项目页读只读视图，不跳客户页（客户页会摆客户名下别的项目、负责人）
  // 公海里本人放回的（E-857）：回避下靠创建人豁免才看得到的也算，同样留在项目页读只读视图
  const 放回人 = p.pooledAt ? await 项目回避人含老数据(prisma, p) : null;
  if (创建人只读看(me, { ...p, 已加入 }, 组织, await 回避下靠创建人豁免(me, { pooledAt: p.pooledAt, creatorId: p.creatorId }, 放回人))) return { 种: "留" };
  // 只负责项目的人（仅项目，lib/enterprise/project-only-customers.ts）：客户看不到也跳客户页，那边是受限客户详情
  if (!(await 看得到的客户([p.customerId])).has(p.customerId) && !(await 仅项目可见(me, p.customerId))?.includes(p.id)) return { 种: "留" };
  if (p.pooledAt && 原负责人回避()) {
    const 上一任 = await 项目回避人含老数据(prisma, p); // Project.poolPrevOwnerId（E-417 包 2）；列没记的老数据照旧按 ownerId 认
    // 市场成员创建人自己放回的：回避只拦领、不拦看（E-855 / E-857），仍留在项目页读只读视图
    if (me.id === 上一任 && !(p.creatorId === me.id && 创建人算市场成员(组织, me.id)) && !(await 回避豁免(me))) return { 种: "无" };
  }
  // 别线公海（P-公海-21、T-0759）：客户页那边只读或没有这个项目的内容，留在项目页（回避上面先判过）
  if (await 停项目页(me, p)) return { 种: "留" };
  return { 种: "客户页", 到: 客户页项目地址(p.customerId, p.id) };
}

/** 别线公海里该停在项目页、不去客户页的：项目不在公海而客户在别线公海；或项目自己在别线公海而客户不在（客户也在的照旧去客户只读页） */
export async function 停项目页(me: SessionUser, p: { id: string; customerId: string; pooledAt: Date | null }): Promise<boolean> {
  if (!p.pooledAt) return 别线公海只读(me, p.customerId);
  return (await 别线公海项目只给名(me.id, [p.id])).has(p.id) && !(await 别线公海只读(me, p.customerId));
}

/** 名字带号码、看的人要打码：地址栏里只用号码以外最长的那一段搜（原名的子串，照样搜得到那一行） */
export async function 市场转向地址(me: { id: string }, p: { id: string; name: string }): Promise<string> {
  const 显 = await 单名打过码(p.name, p.id, me.id);
  const q = 显 === p.name ? p.name : 显.split(/[\d\s+\-()（）]*\*{4}[\d\s+\-()（）]*/).map((x) => x.trim()).sort((a, b) => b.length - a.length)[0];
  return `/customers?${q ? `q=${encodeURIComponent(q)}&` : ""}hl=${encodeURIComponent(p.id)}`;
}
