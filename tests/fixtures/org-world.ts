/**
 * org-world 组织夹具（T-0568）：一次造出贴近 c2 真实维度的组织世界，供可见范围 / 联动 / 停用接任类用例共用。
 * 对应 02-开发与发版/工作方式/c2真实维度清单.md：D3 停用账号、D4 停用人名下数据、D5 兼角色、D7 无上级、D8 三层组织、
 * D9 业务线（内贸 / 外贸 / 不挂线）、D10 项目级（每个客户都有项目）、D11 公海、D12 软删。
 * 数据全部编造（人名叫「甲销」之类的代号，号码 139 + 8 位序号），不含任何真实人名 / 公司名 / 号码。
 * 时钟由调用方注入（建夹具时传 now），夹具里不读系统时钟、不写日历日期。
 * 用法：传一个指向「拷出来的测试库」的 PrismaClient（raw，不带限定钩子），返回带 id / 登录名的句柄。
 * 建之前会清掉组织、客户、项目相关表（同各 db 用例的做法），所以只能用在独占的拷贝库上。
 */
import type { PrismaClient } from "@/generated/prisma";

const 天 = 86_400_000;

export type 世界人 = { id: string; email: string; name: string; bizRole: string; active: boolean };
export type 世界人键 =
  | "总管" | "销管甲" | "销管乙" | "市管" | "兼管" | "销一" | "销二" | "销三" | "无线销" | "无上级" | "教练" | "财务"
  | "兼管下属" | "停用销" | "停用渠运甲" | "停用渠运乙";
export type 世界客户键 = "进行中" | "已结局" | "公海" | "软删" | "停用销名下" | "停用渠运建" | "外贸线" | "兼管名下";
export type 世界 = {
  now: Date;
  人: Record<世界人键, 世界人>;
  部门: { 总部: string; 销售部: string; 销售一组: string; 市场部: string; 财务部: string };
  客户: Record<世界客户键, string>;
  /** 客户键 → 该客户的项目 id（每位客户至少一个项目） */
  项目: Record<世界客户键, string[]>;
  /** 各状态项目 id，方便按状态计数 */
  项目按状态: { 进行中: string[]; 已结局: string[]; 公海: string[]; 软删客户下: string[] };
};

const 清空表 = [
  "EntCoachReply", "EntCoachTopic", "EntNotice", "EntBlocker", "ProjectNodeLog", "ProjectMember", "FollowUpProject", "Project",
  "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp",
  "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim",
  "CustomerCreator", "EntMember", "EntDept",
];

export async function 清空组织世界(raw: PrismaClient): Promise<void> {
  for (const t of 清空表) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
}

export async function 建组织世界(raw: PrismaClient, now: Date): Promise<世界> {
  await 清空组织世界(raw);
  const 部门 = { 总部: "ow_d_root", 销售部: "ow_d_sales", 销售一组: "ow_d_sales_g1", 市场部: "ow_d_mkt", 财务部: "ow_d_fin" };
  // 三层：总部 > 销售部 > 销售一组
  await raw.entDept.createMany({
    data: [
      { id: 部门.总部, name: "总部" },
      { id: 部门.销售部, name: "销售部", parentId: 部门.总部 },
      { id: 部门.销售一组, name: "销售一组", parentId: 部门.销售部 },
      { id: 部门.市场部, name: "市场部", parentId: 部门.总部 },
      { id: 部门.财务部, name: "财务部", parentId: 部门.总部 },
    ],
  });

  type 行 = { 键: 世界人键; bizRole: string; dept?: string; line?: string; mgr?: 世界人键; 停用?: boolean; title?: string; role?: string };
  const 行们: 行[] = [
    { 键: "总管", bizRole: "director", role: "ADMIN" },
    { 键: "销管甲", bizRole: "sales_mgr", dept: 部门.销售部, line: "内贸", mgr: "总管" },
    { 键: "销管乙", bizRole: "sales_mgr", dept: 部门.销售部, line: "外贸", mgr: "总管" },
    { 键: "市管", bizRole: "marketing_mgr", dept: 部门.市场部, mgr: "总管" },
    // 兼角色：销售管理兼市场管理
    { 键: "兼管", bizRole: "sales_mgr,marketing_mgr", dept: 部门.销售部, line: "内贸", mgr: "总管" },
    { 键: "兼管下属", bizRole: "sales", dept: 部门.销售部, line: "内贸", mgr: "兼管" },
    // 销管甲的下属（在职 + 已停用，停用后 managerId 照留）
    { 键: "销一", bizRole: "sales", dept: 部门.销售一组, line: "内贸", mgr: "销管甲" },
    { 键: "销二", bizRole: "sales", dept: 部门.销售一组, line: "内贸", mgr: "销管甲" },
    { 键: "停用销", bizRole: "sales", dept: 部门.销售一组, line: "内贸", mgr: "销管甲", 停用: true },
    { 键: "停用渠运甲", bizRole: "channel_ops", dept: 部门.市场部, mgr: "销管甲", 停用: true },
    // 销管乙的下属
    { 键: "销三", bizRole: "sales", dept: 部门.销售部, line: "外贸", mgr: "销管乙" },
    { 键: "无线销", bizRole: "sales", dept: 部门.销售部, mgr: "销管乙" },
    // 市场管理的停用下级（建过客户）
    { 键: "停用渠运乙", bizRole: "channel_ops", dept: 部门.市场部, mgr: "市管", 停用: true },
    // 无上级、在职
    { 键: "无上级", bizRole: "sales", line: "内贸" },
    { 键: "教练", bizRole: "coach", mgr: "总管" },
    { 键: "财务", bizRole: "project_ops", dept: 部门.财务部, mgr: "总管", title: "财务" },
  ];
  const 编号 = (k: 世界人键) => `ow_${k}`;
  const 人 = {} as Record<世界人键, 世界人>;
  for (const r of 行们) {
    const id = 编号(r.键);
    人[r.键] = { id, email: `${id}@org-world.test`, name: r.键, bizRole: r.bizRole, active: !r.停用 };
    await raw.user.create({ data: { id, email: 人[r.键].email, name: r.键, password: "x", role: r.role ?? "SALES", title: r.title ?? "销售", active: !r.停用 } });
  }
  await raw.entMember.createMany({
    data: 行们.map((r) => ({ userId: 编号(r.键), bizRole: r.bizRole, deptId: r.dept ?? null, line: r.line ?? null, managerId: r.mgr ? 编号(r.mgr) : null })),
  });

  let 序 = 0;
  const 建客户 = async (键: 世界客户键, 负责: 世界人键, opt: { 建?: 世界人键; line?: string; 软删?: boolean; 公海?: boolean } = {}) => {
    序 += 1;
    const c = await raw.customer.create({
      data: {
        name: `世界客户${序}${键}`, phone: `139${String(序).padStart(8, "0")}`, salesOwnerId: 人[负责].id, bizLine: opt.line ?? null,
        createdAt: new Date(now.getTime() - 60 * 天), deletedAt: opt.软删 ? new Date(now.getTime() - 3 * 天) : null,
      },
    });
    if (opt.建) await raw.customerCreator.create({ data: { customerId: c.id, userId: 人[opt.建].id } });
    if (opt.公海) await raw.customerPool.create({ data: { customerId: c.id, userId: 人[负责].id, reason: "手动", at: new Date(now.getTime() - 5 * 天) } });
    return c.id;
  };
  const 建项目 = async (客户: string, 名: string, 负责: 世界人键, o: { 建?: 世界人键; phase?: string; node?: string; result?: string; 公海?: boolean } = {}) => {
    const p = await raw.project.create({
      data: {
        name: 名, customerId: 客户, ownerId: 人[负责].id, creatorId: 人[o.建 ?? 负责].id, phase: o.phase ?? "商机", node: o.node ?? "明确需求",
        result: o.result ?? null, pooledAt: o.公海 ? new Date(now.getTime() - 5 * 天) : null, poolPrevOwnerId: o.公海 ? 人[负责].id : null,
        createdAt: new Date(now.getTime() - 40 * 天),
      },
    });
    return p.id;
  };

  const 客户 = {} as Record<世界客户键, string>;
  const 项目 = {} as Record<世界客户键, string[]>;
  const 状态 = { 进行中: [] as string[], 已结局: [] as string[], 公海: [] as string[], 软删客户下: [] as string[] };

  客户.进行中 = await 建客户("进行中", "销一", { line: "内贸" });
  项目.进行中 = [await 建项目(客户.进行中, "项目进行中", "销一")];
  状态.进行中.push(...项目.进行中);

  客户.已结局 = await 建客户("已结局", "销二", { line: "内贸" });
  项目.已结局 = [await 建项目(客户.已结局, "项目已结局", "销二", { phase: "订单", node: "交付", result: "成功交付" })];
  状态.已结局.push(...项目.已结局);

  客户.公海 = await 建客户("公海", "销三", { line: "外贸", 公海: true });
  项目.公海 = [await 建项目(客户.公海, "项目公海", "销三", { 公海: true })];
  状态.公海.push(...项目.公海);

  客户.软删 = await 建客户("软删", "销一", { 软删: true });
  项目.软删 = [await 建项目(客户.软删, "项目软删客户下", "销一")];
  状态.软删客户下.push(...项目.软删);

  // D4：负责人已停用、不在公海的客户 + 进行中的项目（停用前上级是销管甲）
  客户.停用销名下 = await 建客户("停用销名下", "停用销", { 建: "停用销", line: "内贸" });
  项目.停用销名下 = [await 建项目(客户.停用销名下, "项目停用销名下", "停用销")];
  状态.进行中.push(...项目.停用销名下);

  // 市场管理的停用下级建的客户，现由在职销售负责
  客户.停用渠运建 = await 建客户("停用渠运建", "无线销", { 建: "停用渠运乙" });
  项目.停用渠运建 = [await 建项目(客户.停用渠运建, "项目停用渠运建", "无线销", { 建: "停用渠运乙" })];
  状态.进行中.push(...项目.停用渠运建);

  客户.外贸线 = await 建客户("外贸线", "销三", { line: "外贸" });
  项目.外贸线 = [await 建项目(客户.外贸线, "项目外贸线", "销三")];
  状态.进行中.push(...项目.外贸线);

  客户.兼管名下 = await 建客户("兼管名下", "兼管", { line: "内贸" });
  项目.兼管名下 = [await 建项目(客户.兼管名下, "项目兼管名下", "兼管")];
  状态.进行中.push(...项目.兼管名下);

  return { now, 人, 部门, 客户, 项目, 项目按状态: 状态 };
}
