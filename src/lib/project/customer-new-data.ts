/** 客户页「新增项目」弹窗要的只读数据（从 customers/[id]/project-actions.ts 抽出，动作仍在那边） */
import { 后售客户们 } from "@/lib/project/after-sale";
import { 时刻转北京墙钟 } from "@/lib/project/time-fields";
import { 可记沟通项目们 } from "@/lib/project/follow-needs-project";
import { prisma, defaultClient } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 企业级别 } from "@/lib/enterprise/customer-v2";
import { requireUser } from "@/lib/auth";
import { getBusiness } from "@/lib/business";
import { 同事的客户, 看全部, 教练可建项目 } from "@/lib/team-scope";
import { 有规矩 } from "@/lib/house-rules";
import { 权限组织 } from "@/lib/enterprise/org";
import { 别线公海只读 } from "@/lib/enterprise/pool-line-view";
import { 没设业务角色, 只读角色 } from "@/lib/enterprise/permissions";
import { 定分配方式, 新建分配方式数据 } from "@/lib/project/after-create-assign";
import { 客户在市场手里, 算市场转客户 } from "@/lib/enterprise/market-transfer";
import { 分配带走的同事项目 } from "@/lib/carry-over-db";
import { 按客户打过码, 名字打码器 } from "@/lib/enterprise/name-mask";
import type { 转走项目预览 } from "@/lib/carry-over";
import { 是项目线, type 项目线 } from "@/lib/enterprise/assign-line";
import { 区域线of, 按区域分配of, 电话定线 } from "@/lib/enterprise/customer-region";
import { 客户号们 } from "@/lib/enterprise/assign-direction-db";
import type { 线 } from "@/lib/enterprise/lead-assign";

/** 客户区域线：这位客户的地址认出的线（大陆 内贸 / 非大陆 外贸，没填 = null）；市场成员选自动分配时界面只读显示，项目所在地另填了界面再看 */
export type 新项目分配数据 = Awaited<ReturnType<typeof 新建分配方式数据>> & { 客户业务线: 项目线 | null; 客户区域线: 线 | null; 客户有地址: boolean;
  /** 这位客户的号按电话认出的线（11-18 分配方向第二步）；认不出 = null */
  客户电话线: 线 | null;
  /** 客户的来源渠道：新项目的项目来源默认带它，建时可另选（P-删-03，审核 11-18 P1-1） */
  客户渠道: string | null;
  /** 后售培育（P-界面-63，T-0570 放宽）：这位客户名下有订单阶段在途或交付结清的项目（after-sale.ts 后售客户们，看全部）。向导里「潜客培育」那一项显示成后售培育，存的照旧潜客培育 */
  客户有交付结清?: boolean;
  /** T-1214：新建表单认出自己名下的老客户时只读摆的几样；不是我名下 = 不给 */
  资料?: { 级别: string | null; 联系人: string | null; 最近沟通: { 时间: string; 内容: string } | null; /** 我能往里记沟通的项目（「只记到现有项目」挑哪个） */ 项目们: { id: string; name: string; 回复开始?: string | null; 回复结束?: string | null }[] };
  /** 兼教练在同事的客户下建项目：有值 = 只能自己负责，表单把指定 / 自动 / 公海置灰并写这句原因；其余 undefined */
  只能自己负责?: string };

/** 级别、主要联系人、最近一次沟通（走限定层：看不到的项目上的沟通不算进来） */
async function 老客户资料(me: Awaited<ReturnType<typeof requireUser>>, customerId: string, 级别: string | null | undefined): Promise<NonNullable<新项目分配数据["资料"]>> {
  const [人, 沟, 记] = await Promise.all([
    prisma.contact.findFirst({ where: { customerId, isPrimary: true, deletedAt: null }, select: { name: true } }),
    prisma.followUp.findFirst({ where: { customerId, deletedAt: null, status: "已完成", type: { notIn: ["TASK", "REMIND"] } }, orderBy: { occurredAt: "desc" }, select: { occurredAt: true, content: true } }),
    可记沟通项目们(me, customerId),
  ]);
  const 时们 = await 看全部(() => 分段查(记.可记.map((x) => x.id), (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: { id: true, replyStartAt: true, replyEndAt: true } })));
  const 回复of = (id: string) => { const p = 时们.find((x) => x.id === id); return { 回复开始: 时刻转北京墙钟(p?.replyStartAt), 回复结束: 时刻转北京墙钟(p?.replyEndAt) }; };
  return 按客户打过码({ 级别: 企业级别(级别), 联系人: 人?.name || null, 最近沟通: 沟 ? { 时间: 沟.occurredAt.toISOString(), 内容: 沟.content.slice(0, 120) } : null, 项目们: 记.可记.map((x) => ({ id: x.id, name: x.name, ...回复of(x.id) })) }, customerId);
}

/** 兼教练在同事的客户下建项目：只能自己负责（服务端拒、表单置灰都用这句） */
export const 教练建只自己话 = "在同事的客户下建项目，只能自己负责";

export async function 取新项目分配数据(customerId: string): Promise<新项目分配数据 | null> {
  try {
    const me = await requireUser();
    if (!有规矩("项目") || (await getBusiness()).projectMode !== true) return null;
    const 客户 = await prisma.customer.findUnique({ where: { id: String(customerId ?? "") }, select: { bizLine: true, addrCountry: true, addrProvince: true, addrCity: true, addrDistrict: true, channelId: true, salesOwnerId: true, extra: { select: { level: true } } } });
    if (!客户) return null;
    // 别线公海客户只给名（P-公海-21）：线、地址、渠道、电话认出的线都不给；公海客户本来就要先领取才能建项目
    if (await 别线公海只读(me, String(customerId))) return null;
    const 区域线 = 区域线of(客户);
    const 资料 = 客户.salesOwnerId === me.id ? await 老客户资料(me, String(customerId), 客户.extra?.level) : null;
    return {
      ...(资料 ? { 资料 } : {}),
      ...(await 新建分配方式数据(me)), 客户业务线: 是项目线(客户.bizLine) ? 客户.bizLine : null,
      客户区域线: 区域线, 客户有地址: !!(客户.addrCountry || 客户.addrProvince || 客户.addrCity || 客户.addrDistrict),
      客户电话线: 电话定线(await 客户号们(String(customerId)), { 国家: 客户.addrCountry }),
      客户渠道: 客户.channelId ?? null,
      客户有交付结清: (await 后售客户们([String(customerId)])).has(String(customerId)),
      ...((await 同事的客户(defaultClient, String(customerId))) && (await 教练可建项目(defaultClient, String(customerId))) ? { 只能自己负责: 教练建只自己话 } : {}),
    };
  } catch {
    return null;
  }
}

/**
 * 客户页新建项目之前列出会一起转走的项目（含同事在推的，写项目名和负责人；P-转-07、E-1016）：这次建完会走 X-18（指定给销售 / 自动分配）、客户名下有同事的项目才有，条件同分配弹窗（分配带走的项目）。
 * 门和 给客户建项目 一样；看不到的、建不了的、算不出来的都回 0 个：不拦，建的时候服务端照常查。只读
 */
export async function 取建项目带走的项目(customerId: string, 项目: { 分配方式?: number | null; ownerId?: string | null; 业务线?: string | null }): Promise<转走项目预览> {
  const 不弹: 转走项目预览 = { 项目数: 0, 项目: [] };
  const me = await requireUser();
  try {
    if (!有规矩("项目") || (await getBusiness()).projectMode !== true || typeof customerId !== "string" || !项目 || typeof 项目 !== "object") return 不弹;
    if (!(await prisma.customer.findUnique({ where: { id: customerId }, select: { id: true } })) || ((await 同事的客户(defaultClient, customerId)) && !(await 教练可建项目(defaultClient, customerId)))) return 不弹;
    const org = await 权限组织();
    if (!org || 没设业务角色(org, me.id) || 只读角色(me, org)) return 不弹;
    const 接手人 = typeof 项目.ownerId === "string" ? 项目.ownerId : "";
    // 没带分配方式、负责人又不是自己 = 指定给别人（同 给客户建项目）
    const 分配 = await 定分配方式(me, { 分配方式: 项目.分配方式 ?? 0, ownerId: 接手人 });
    if ("error" in 分配) return 不弹;
    // 自动分配还没挑人（挑的都是销售）；业务线暂不分配的不自动分（建好再分）；市场成员按客户区域定，不看业务线（P-转-26）
    const 自动 = 分配.i === 1 && (项目.业务线 !== "暂不分配" || 按区域分配of(org, me.id));
    const 指定给别人 = 分配.i === 0 && !!接手人 && 接手人 !== me.id;
    if (!自动 && !指定给别人) return 不弹;
    const 打 = await 名字打码器(); // T-1099：在 看全部 外认人
    return await 看全部(async () => {
      const 客户 = await prisma.customer.findUnique({ where: { id: customerId }, select: { id: true, salesOwnerId: true, pool: { select: { customerId: true } } } });
      if (!客户 || !(自动 ? 客户在市场手里(org, 客户) : 算市场转客户(org, 客户, 接手人))) return 不弹;
      return 分配带走的同事项目([客户], 自动 ? "" : 接手人, [], 打);
    });
  } catch {
    return 不弹;
  }
}
