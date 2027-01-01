import { 分段查 } from "@/lib/sql-chunk";
import { prisma } from "@/lib/prisma";
import { 负责人显示名 } from "@/lib/pool";
import { requireUser } from "@/lib/auth";
import { 搜索词, 号码藏着, 联系人号码微信条件, 散联系人号码条件, 客户名或整号 } from "@/lib/biz-core/search-keyword";
import ContactsView from "./ContactsView";
import type { Prisma } from "@/generated/prisma";
import { 公海文字打码, 号码脱敏器按客户, 公海脱敏, 公海脱敏文字, 公海名打码, 在公海的客户们, 微信脱敏器 } from "@/lib/biz-core/phone-mask";
import { 非别线公海客户条件 } from "@/lib/biz-core/pool-line-view";
import { 负责人候选 } from "@/lib/biz-core/owner-candidates";
import { 号码种类表, 联系人另挂 } from "@/lib/enterprise/customer-v2-db";
import { 有规矩 } from "@/lib/house-rules";
import { 权限组织 } from "@/lib/biz-core/org";
import { 被新建限角色拦, 只看的人, 只读角色 } from "@/lib/biz-core/permissions"; import { 只看写挡话 } from "@/lib/enterprise/create-why";
import { 客户显名 } from "@/lib/biz-core/customer-title";
import { 页面可选项 } from "@/lib/biz-core/dict";
import { 名字打码页, 名字打码器, 备注打码 } from "@/lib/biz-core/name-mask";

export const dynamic = "force-dynamic";

async function ContactsPage({
  searchParams,
}: {
  searchParams: Promise<{ keyword?: string }>;
}) {
  const me = await requireUser();
  const sp = await searchParams;
  // 关键词去掉前后空格再搜（2026-10-04 J-008）：复制来的「张三 」原来一个都搜不到
  const 词 = 搜索词(sp.keyword);
  // 企业版电话设成「藏」的人不按号码搜（Y27）；开关关着照旧
  const 藏号 = !!词 && (await 号码藏着());
  const 号码条件 = 词 && !藏号 ? await 散联系人号码条件(词) : [];

  const 号码微信 = 词 ? await 联系人号码微信条件(词, !藏号) : [];
  // 客户名 / 简称：不在公海的包含；公海里号码型只认整号（同全局搜索的客户名）
  const 客户名 = 词 ? await 客户名或整号(词) : null;
  // 开关「公海按业务线」开着：别线公海客户只给名（P-公海-21），名下联系人整行不出、不计数；关着 = null，与之前一样
  const 非别 = await 非别线公海客户条件(me);
  const 词条件: Prisma.ContactWhereInput = 词
    ? {
        OR: [
          { name: { contains: 词 } },
          // 号码、微信（搜索框写着能搜微信，2026-10-02 排查 H6）：公海客户名下的联系人只认整号 / 整串相等（防片段试探打码号）
          ...号码微信,
          ...(客户名 ? [{ customer: 客户名 }] : []),
          { customer: { school: { contains: 词 } } },
        ],
      }
    : {};
  const where: Prisma.ContactWhereInput = 非别 ? { AND: [词条件, { customer: { is: 非别 } }] } : 词条件;

  // 未归属保留原客户名，搜索它不会重新关联已删除的客户，也不会扩大账号可见范围。
  const 散的where: Prisma.UnassignedContactWhereInput = 词
    ? { OR: [{ name: { contains: 词 } }, ...号码条件, ...(藏号 ? [] : [{ wechat: { contains: 词 } }]), { fromCustomerName: { contains: 词 } }] }
    : {};

  const [总数, rows, 散的总数, 散的, firstCustomer, users] = await Promise.all([
    // take: 300 取回来的行数不是总数，分页条会拿它冒充总数。见 leads/page.tsx 的说明
    prisma.contact.count({ where }),
    prisma.contact.findMany({
      where,
      // 只按时间倒序（11-03 C1-9）：原来关键优先，新加的非关键联系人排到最后一页，像没加上；关键的行上有标
      orderBy: [{ createdAt: "desc" }],
      take: 300,
      include: {
        customer: { select: { id: true, name: true, shortName: true, customerNo: true, school: true, salesOwner: { select: { id: true, name: true, email: true } } } },
      },
    }),
    prisma.unassignedContact.count({ where: 散的where }),
    prisma.unassignedContact.findMany({ where: 散的where, orderBy: { detachedAt: "desc" }, take: 300 }),
    // 只判断是否可添加；候选由表单按需搜索，不拉整表。
    prisma.customer.findFirst({ select: { id: true } }),
    // 只拿来判断「是不是只有一个人」（负责人那一列摆不摆，见 lib/solo.ts）
    负责人候选(),
  ]);
  const 按 = await 号码脱敏器按客户(rows.map((c) => c.customer.id)); // 联系人所属客户若只因市场下级建过项目才看得到，号码一律藏（T-0527）
  const 号 = 按(null); // 未归属联系人没有客户
  const 微 = await 微信脱敏器();
  // 公海客户名下的联系人：号码、微信、邮箱在服务端打公海码（E-628 三）
  const 公海们 = 有规矩("客户") ? await 在公海的客户们(rows.map((c) => c.customer.id)) : new Set<string>();
  // 企业版联系人挂多位客户（P13）：所属客户后面摆 +N，鼠标停上去看另外挂在哪几位（开关关着给空）
  const 另挂 = await 联系人另挂(rows.map((c) => c.id)), 打 = await 名字打码器(); // 另挂的是别家客户（T-1099）
  /*
    企业版「添加联系人」用和客户页一样的表单（号码几行、职务下拉、新几格）：原来这页走老表单只交电话，
    号码查重没跑、同一个号挂到两位客户下，新增和编辑的格子也对不上（11-03 完成度 B7-1）
  */
  const 企 = 有规矩("客户");
  const 只能看 = 企 && 只读角色(me, await 权限组织());
  // 只读又看不到电话的人（教练）：未归属备注里记着移出时的号，打码了再发。能保存的人发原文，不然存回去盖掉真号（T-1358）
  const 备注藏号 = 只能看 && (await 号码藏着());
  const [号码种类, 职务选项] = await Promise.all([
    企 ? 号码种类表().then((t) => t.map((x) => ({ 名: x.名, kind: x.kind, active: x.active }))) : undefined,
    企 ? 页面可选项("contactTitle") : undefined,
  ]);

  // 挂回原客户时那位另有关键联系人的，表单写出是谁、不预勾（T-1358）
  const 现关键 = new Map((await 分段查([...new Set(散的.flatMap((u) => (u.fromCustomerId ? [u.fromCustomerId] : [])))], (段) => prisma.contact.findMany({ where: { customerId: { in: 段 }, isPrimary: true, deletedAt: null },
    select: { customerId: true, name: true },
  }))).map((c) => [c.customerId, 打.名(c.name, c.customerId)]));

  return (
    <ContactsView
      总数={总数 + 散的总数}
      keyword={sp.keyword ?? ""}
      学员们={[]}
      有客户={Boolean(firstCustomer)}
      能新建客户={!被新建限角色拦(me, await 权限组织()) && !只看的人(await 权限组织(), me.id)}
      只能看={只能看}
      新建挡话={只看写挡话(await 权限组织(), me.id) ?? undefined}
      users={users}
      号码种类={号码种类}
      职务选项={职务选项}
      rows={rows.map((c) => ({
        id: c.id,
        name: c.name,
        position: c.position,
        phone: 公海脱敏(按(c.customer.id), 公海们.has(c.customer.id))(c.phone),
        email: 公海脱敏文字(公海们.has(c.customer.id))(c.email),
        wechat: 公海脱敏文字(公海们.has(c.customer.id))(微(c.customer.id)(c.wechat)),
        isPrimary: c.isPrimary,
        fromCustomerId: null as string | null,
        wasPrimary: null as boolean | null,
        现关键: null as string | null,
        remark: 备注打码(打, 公海文字打码(c.remark, 公海们.has(c.customer.id)), c.customer.id),
        updatedAt: c.updatedAt.toISOString(),
        未归属: false,
        原来: null as string | null,
        customerId: c.customer.id,
        // 全称选填（11-19）：所属客户没全称的叫显名（简称 → 客户编号）
        customerName: 公海名打码(客户显名(c.customer), 公海们.has(c.customer.id)),
        school: c.customer.school,
        ownerName: 负责人显示名(c.customer.salesOwner.name),
        ownerId: c.customer.salesOwner.id,
        ownerEmail: c.customer.salesOwner.email,
        也挂在: (另挂[c.id] ?? []).map((x) => 打.名(x.name, x.id)),
      })).concat(
        散的.map((u) => ({
          id: u.id,
          name: u.name,
          position: u.position,
          phone: 号(u.phone),
          email: u.email,
          wechat: 微(null)(u.wechat),
          isPrimary: false,
          fromCustomerId: u.fromCustomerId,
          wasPrimary: u.wasPrimary,
          现关键: (u.fromCustomerId ? 现关键.get(u.fromCustomerId) : null) ?? null,
          remark: 备注打码(打, 公海文字打码(u.remark, 备注藏号), u.fromCustomerId ?? "?"),
          updatedAt: u.updatedAt.toISOString(),
          未归属: true,
          原来: u.fromCustomerName,
          customerId: "",
          customerName: "",
          school: null,
          ownerName: "",
          ownerId: "",
          ownerEmail: "",
          也挂在: [] as string[],
        })),
      )}
    />
  );
}

/** 名字里的手机号按看的人打码（T-1099） */
export default 名字打码页(ContactsPage);
