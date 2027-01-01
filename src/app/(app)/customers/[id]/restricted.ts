/**
 * 受限客户详情（只负责项目的人，用户 11-12 定；集合见 lib/enterprise/project-only-customers.ts）：
 * 客户我按现有规则看不到，但名下有我负责、不在公海的项目——点进 /customers/<id> 给这一份，不给原来的客户详情。
 *
 *   - 左栏 = 客户只读卡同一份（lib/enterprise/customer-readonly-card.ts 读卡底子 / 拼卡）：客户资料白名单、联系人姓名职务，
 *     只有我自己项目上的联系人给联系方式；不给负责人、级别、状态、备注、客户手机号。我自己建的、挂在我项目上的联系人多给编号（能改）
 *   - 右边 = 只有我自己的项目（读项目区，不数同事项目的锁）；沟通只取我这几个项目上的（含前任记在这几个项目上的），
 *     不调 客户沟通汇总（那里有客户级老跟进、别的项目）；待办只取我名下的
 * 受限页不出「项目已转走」回执（会带出同客户别的项目名和现负责人名，和「只给我自己的项目」不符），读项目区传 不取回执。
 * 客户本身照旧改不了：客户 update / 转让 / 放公海 / 删除 / 三态都走限定层，这里不开任何写入口。
 */
import { 冷却收起的沟通, 冷却内容不显示 } from "@/lib/enterprise/cooldown-talk-hide";
import { 后售项目们 } from "@/lib/project-core/after-sale";
import type { SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { scheduleValue } from "@/lib/schedule-date";
import { 仅项目可见 } from "@/lib/enterprise/project-only-customers";
import { 读卡底子, 拼卡, type 客户只读卡 } from "@/lib/enterprise/customer-readonly-card";
import { 号码脱敏器按客户, 微信类, 微信脱敏器 } from "@/lib/enterprise/phone-mask";
export { 受限页头名 } from "@/lib/pool-phone-mask";
import { 联系人号码们, 页面号码种类表 } from "@/lib/enterprise/customer-v2-db";
import { 页面可选项, 预读页面字典 } from "@/lib/enterprise/dict";
import { 企业版字典, 本套位置 } from "@/lib/project-core/nodes";
import { 读项目区 } from "./project-zone";
import { 项目详情字典们 } from "../../projects/[id]/load";
import type { 项目区数据 } from "./ProjectZone";
import type { ContactRow } from "./types";
import { 客户抬头, 抬头节点们 } from "@/lib/enterprise/customer-title";
import { 项目字们 } from "@/lib/enterprise/todo-project";
import { 转让置灰话 } from "@/lib/enterprise/transfer-why-off";
import { 权限组织 } from "@/lib/enterprise/org";

/** 我这几个项目上的一条沟通（只读，按项目摆） */
export type 受限沟通 = { id: string; 项目: { id: string; 名: string }; occurredAt: string; type: string; method: string | null; content: string; who: string };

export type 受限客户详情 = {
  客户: { id: string; name: string; 在公海?: boolean };
  卡: 客户只读卡;
  /** 我自己建的、挂在我项目上的联系人：编辑框要的整行（号码过脱敏器，同客户详情页） */
  可改联系人: ContactRow[];
  项目区: 项目区数据;
  沟通: 受限沟通[];
  待办: {
    任务: { id: string; 项目?: string; title: string; dueAt: string | null; dueHasTime: boolean | null; 接手自?: string }[];
    计划: { id: string; 项目?: string; subject: string; plannedAt: string | null; plannedHasTime: boolean | null; 接手自?: string }[];
  };
  号码种类: { 名: string; kind: string; active: boolean }[];
  职务选项: string[];
  /** 客户转不了的原因（T-1102）：「更多操作」里灰着那项写这句；切视图看人时不给。只给这句话，不给负责人是谁 */
  转让灰: string | null;
};

/** 号码类的几种过脱敏器，微信、邮箱这些照旧（同客户详情页联系人的口径） */
const 打码种类 = new Set(["phone", "landline", "whatsapp", "fax"]);
const 沟通上限 = 200;

/** 读受限详情：不是「仅项目」客户（看不到、或本来就看得到）= null，页面照旧 404 / 走原详情 */
export async function 读受限客户详情(me: SessionUser, customerId: string, 要的: string | null): Promise<受限客户详情 | null> {
  const 我的项目 = await 仅项目可见(me, customerId);
  if (!我的项目?.length) return null;
  const 底 = await 读卡底子(customerId, me.id);
  // 客户在公海时这一页不给（读卡底子认的是库里有没有公海行，不看回避）。页头组件仍按 在公海 打号码型名，只是这里给不出 true。
  if (!底 || 底.在公海) return null;
  预读页面字典(["contactTitle", "contactKind", ...项目详情字典们]);

  // 绕开限定层的读一律写明字段：客户本身看不到
  const [客户行, 项目行, 我建的, 号] = await Promise.all([
    看全部(() => prisma.customer.findFirst({ where: { id: customerId, deletedAt: null }, select: { id: true, salesOwnerId: true, name: true, shortName: true, customerNo: true, customerType: true, addrCountry: true, addrProvince: true, addrCity: true, addrDistrict: true } })),
    看全部(() => prisma.project.findMany({
      where: { id: { in: 我的项目 }, customerId, ownerId: me.id, pooledAt: null },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      select: { id: true, name: true, phase: true, node: true, result: true, pooledAt: true },
    })),
    看全部(() => prisma.contact.findMany({
      where: { customerId, deletedAt: null, isPrimary: false, createdById: me.id, id: { in: [...底.自己项目的人] } },
      orderBy: { createdAt: "asc" },
      select: {
        id: true, name: true, position: true, phone: true, email: true, wechat: true, remark: true, updatedAt: true,
        gender: true, birthday: true, hobby: true, address: true,
        contactMethods: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { kind: true, value: true } },
      },
    })),
    号码脱敏器按客户([customerId], me.id).then((按) => 按(customerId)),
  ]);
  if (!客户行 || !项目行.length) return null;
  const 微 = (await 微信脱敏器(me.id))(customerId);
  const 项目们 = 项目行.map((p) => ({ ...本套位置(p, 企业版字典), id: p.id, name: p.name, pooledAt: p.pooledAt }));
  const ids = 项目们.map((p) => p.id);
  const 项目名 = new Map(项目们.map((p) => [p.id, p.name]));

  const [卡, 项目区, 沟通行, 任务, 计划, 号码种类, 职务选项] = await Promise.all([
    拼卡(me, customerId, 底, new Set(我建的.map((c) => c.id))),
    读项目区(me, customerId, 项目们, 要的, { 不数锁: true, 不取回执: true }),
    看全部(() => prisma.followUpProject.findMany({
      where: { projectId: { in: ids }, followUp: { deletedAt: null } },
      orderBy: [{ followUp: { occurredAt: "desc" } }, { followUpId: "desc" }],
      take: 沟通上限,
      select: { projectId: true, followUp: { select: { id: true, occurredAt: true, type: true, method: true, content: true, ownerId: true, customerId: true } } },
    })),
    // 待办：只我名下的（带限定，Task / FollowPlan 本来就按 ownerId 放给我）
    prisma.task.findMany({ where: { customerId, ownerId: me.id, done: false }, orderBy: [{ dueAt: "asc" }, { id: "asc" }], take: 20, select: { id: true, tagProjectId: true, title: true, dueAt: true, dueOn: true, dueHasTime: true, carriedFrom: true } }),
    prisma.followPlan.findMany({ where: { customerId, ownerId: me.id, done: false }, orderBy: [{ plannedAt: "asc" }, { id: "asc" }], take: 20, select: { id: true, tagProjectId: true, subject: true, plannedAt: true, plannedOn: true, plannedHasTime: true, carriedFrom: true } }),
    页面号码种类表().then((t) => t.map((x) => ({ 名: x.名, kind: x.kind, active: x.active }))),
    页面可选项("contactTitle"),
  ]);
  const 项目话 = await 项目字们(me, [...任务, ...计划].map((x) => ({ id: x.id, customerId, tagProjectId: x.tagProjectId })));
  const 记的人 = new Map((await 看全部(() => prisma.user.findMany({ where: { id: { in: [...new Set(沟通行.map((r) => r.followUp.ownerId))] } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));

  const 收 = await 冷却收起的沟通(me, 沟通行.map((r) => r.followUp)); // 本人回避期内的收正文，行照给（T-0804）

  return {
    // 页头和客户详情同一个抬头算法（11-19 客户名称选填：没全称也不空，最后兜客户编号）。
    // 全空客户写项目名（F-040）：这里只拿我自己最近动过的那个项目的名字，别人的项目名不给仅项目的人看
    客户: { id: 客户行.id, name: 客户抬头(客户行, 仅我的项目名((await 抬头节点们(prisma, [客户行], 后售项目们))[客户行.id], 项目行[0]?.name)) },
    卡,
    可改联系人: 我建的.map((c) => ({
      id: c.id, name: c.name, position: c.position, phone: 号(c.phone), email: c.email, wechat: 微(c.wechat),
      // 受限详情里联系人不能设主要联系人（第一期）
      isPrimary: false,
      remark: c.remark, updatedAt: c.updatedAt.toISOString(),
      gender: c.gender, birthday: c.birthday, hobby: c.hobby, address: c.address,
      号码们: 联系人号码们(c, c.contactMethods).map((x) => ({ kind: x.kind, value: 打码种类.has(x.kind) ? 号(x.value) : 微信类(x.kind) ? 微(x.value) : x.value })),
    })),
    项目区,
    沟通: 沟通行.map((r) => ({
      id: r.followUp.id, 项目: { id: r.projectId, 名: 项目名.get(r.projectId) ?? "" }, occurredAt: r.followUp.occurredAt.toISOString(),
      type: r.followUp.type, method: r.followUp.method, content: 收.has(r.followUp.id) ? 冷却内容不显示 : r.followUp.content, who: 记的人.get(r.followUp.ownerId) ?? "已不在的成员",
    })),
    待办: {
      任务: 任务.map((t) => ({ id: t.id, 项目: 项目话.get(t.id), title: t.title, dueAt: scheduleValue(t.dueAt, t.dueOn), dueHasTime: t.dueHasTime, ...(t.carriedFrom ? { 接手自: t.carriedFrom } : {}) })),
      计划: 计划.map((p) => ({ id: p.id, 项目: 项目话.get(p.id), subject: p.subject, plannedAt: scheduleValue(p.plannedAt, p.plannedOn), plannedHasTime: p.plannedHasTime, ...(p.carriedFrom ? { 接手自: p.carriedFrom } : {}) })),
    },
    号码种类,
    职务选项,
    转让灰: me.视图由 ? null : 转让置灰话(me, 客户行.salesOwnerId, await 权限组织()),
  };
}

/** 受限详情页头的抬头格（F-040）：节点照旧人人一样（U9），项目名换成我自己项目的名字 */
function 仅我的项目名(格: { 节点: string } | undefined, 我的项目名: string | undefined): { 节点: string; 项目名: string | null } | null {
  if (!格) return null;
  return { 节点: 格.节点, 项目名: 我的项目名 ?? null };
}
