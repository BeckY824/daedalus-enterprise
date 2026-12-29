/** 导入线索「历史沟通待补」「待认领（导入他建）」的读库、落标记部分（口径见 import-history.ts）：列表逐行、各人数、通知、导入落库、老数据回填 */
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { 看全部 } from "../team-scope";
import { 有规矩 } from "@/lib/house-rules";
import { notify } from "../enterprise/notify";
import { getSetting, setSetting, 设置原值们 } from "@/lib/settings";
import { recordAudit } from "@/lib/audit";
import { 补建批次, 补建创建人, 历史分析留痕人 } from "./system-created";
import { 历史待补候选条件, 历史待补通知, 导入待办业务线, 导入待办类们, 定导入待办类, 带销售角色, 带销售类角色 } from "./import-history";
import { 取卡着起点, 取卡着建于起点, 取小标上线时刻, 待认领起点们key } from "./pending-claim-start";
import { 是有效沟通, 不是沟通的类型 } from "../enterprise/reply-notice";
import { 读占位词 } from "../enterprise/tri-state-db";
import { 同号标题 } from "../enterprise/same-number-mark";
import { 离职理由们, 系统操作人 } from "../enterprise/unified-pool";

type 库 = Pick<Prisma.TransactionClient, "project" | "followUp">;

const 块 = 400;
const 分块 = <T,>(a: readonly T[]): T[][] => Array.from({ length: Math.ceil(a.length / 块) }, (_, i) => a.slice(i * 块, i * 块 + 块));
const 系统创建人 = [补建创建人, 历史分析留痕人, "system"];

/**
 * 历史待补现在还算的项目（id + 负责人）：候选（import-history.ts 历史待补候选条件，可再限定在 ids / ownerIds 里）里，
 * 剔掉「负责人本人在这位客户名下记过有效沟通」的（E-577：算他本人客户、补上就撤标；记录人 = 项目负责人、过 是有效沟通，同 reply-overdue.ts 负责人跟过的，
 * 任何时候、挂哪条项目都算）。Prisma where 引用不了记录人 = 项目负责人，所以先取候选、再分段查沟通、在内存里判；IN 一段不超过 块 个（两个 IN 合起来 < 999）
 */
async function 历史待补集合(限: { ids?: readonly string[]; ownerIds?: readonly string[] }, db: 库 = prisma): Promise<{ id: string; ownerId: string }[]> {
  const 候选: { id: string; ownerId: string; customerId: string }[] = [];
  const 查候选 = (额外: Prisma.ProjectWhereInput) => 看全部(() => db.project.findMany({ where: { ...历史待补候选条件, ...额外 }, select: { id: true, ownerId: true, customerId: true } }));
  if (限.ids) for (const 组 of 分块(限.ids)) 候选.push(...(await 查候选({ id: { in: 组 } })));
  else if (限.ownerIds) for (const 组 of 分块(限.ownerIds)) 候选.push(...(await 查候选({ ownerId: { in: 组 } })));
  else 候选.push(...(await 查候选({})));
  const 有 = 候选.filter((p) => p.ownerId);
  if (!有.length) return [];
  const 词 = await 读占位词();
  const 跟过 = new Set<string>();
  for (const 组 of 分块(有)) {
    const 沟通们 = await 看全部(() => db.followUp.findMany({
      where: {
        customerId: { in: [...new Set(组.map((p) => p.customerId))] }, ownerId: { in: [...new Set(组.map((p) => p.ownerId))] },
        deletedAt: null, type: { notIn: [...不是沟通的类型] }, NOT: { title: { startsWith: 同号标题 } },
      },
      select: { customerId: true, ownerId: true, type: true, title: true, content: true, projectNode: { select: { node: true } } },
    }));
    for (const f of 沟通们) if (是有效沟通(f, f.projectNode?.node, 词)) 跟过.add(`${f.customerId}|${f.ownerId}`);
  }
  return 有.filter((p) => !跟过.has(`${p.customerId}|${p.ownerId}`)).map((p) => ({ id: p.id, ownerId: p.ownerId }));
}

/** 全部「历史沟通待补」的项目号（列表 histTodo=1 筛、各人数用；老数据回填前是空的） */
export async function 全部历史待补的ids(db: 库 = prisma): Promise<string[]> {
  return (await 历史待补集合({}, db)).map((p) => p.id);
}

/** 列表 histTodo 筛一句 where 里 id 参数的上限（SQLite 一句 999 个参数，留足别的条件的余量） */
export const 列表筛参数上限 = 900;

/**
 * 列表 histTodo=1 的 where：现算的集合 ≤ 上限 → 直接 id in；超了不拼大 OR，改成「静态候选条件 + 排除掉候选里已不算的」（id notIn 排除集），
 * 在库里筛、分页照旧正确。超了之后两边取小的一边写（集合 ≤ 排除集用 id in 集合，否则用 notIn 排除集）；选中的一边也超上限时分段（in 分段 OR、notIn 分段 AND）
 */
export async function 历史待补列表条件(db: 库 = prisma): Promise<Prisma.ProjectWhereInput> {
  const 集 = new Set(await 全部历史待补的ids(db));
  if (!集.size) return { id: "" };
  const 分段 = (a: string[]) => Array.from({ length: Math.ceil(a.length / 500) }, (_, i) => a.slice(i * 500, i * 500 + 500));
  if (集.size <= 列表筛参数上限) return { OR: 分段([...集]).map((组) => ({ id: { in: 组 } })) };
  const 候选 = await 看全部(() => db.project.findMany({ where: 历史待补候选条件, select: { id: true } }));
  const 排除 = 候选.map((p) => p.id).filter((id) => !集.has(id));
  if (集.size <= 排除.length) return { OR: 分段([...集]).map((组) => ({ id: { in: 组 } })) };
  return { AND: [历史待补候选条件, ...(排除.length ? 分段(排除).map((组) => ({ id: { notIn: 组 } })) : [])] };
}

/** 这批项目里哪些是「历史沟通待补」（只对 importTodo 标了的才查库）。传进来的行要带 id、importTodo */
export async function 历史待补的ids(rows: readonly { id: string; importTodo?: string | null }[], db: 库 = prisma): Promise<Set<string>> {
  const ids = rows.filter((r) => r.importTodo === "历史待补").map((r) => r.id);
  if (!ids.length) return new Set();
  return new Set((await 历史待补集合({ ids }, db)).map((x) => x.id));
}

/** 每人「历史沟通待补」几个（不给 ownerIds = 全部有负责人的） */
export async function 各人历史待补数(ownerIds?: readonly string[], db: 库 = prisma): Promise<Record<string, number>> {
  const 数: Record<string, number> = {};
  for (const g of await 历史待补集合(ownerIds ? { ownerIds } : {}, db)) 数[g.ownerId] = (数[g.ownerId] ?? 0) + 1;
  return 数;
}

/**
 * 上线后给每位负责人发一条汇总通知（一次性脚本或首次扫描调用）。防重发：通知去重键（历史待补通知.键）+ 收件人唯一，同一人同一轮只会记一次，
 * 重跑安全；发过之后他又补完或新增，不会再发（要再发一轮把版本号 +1）。停用的账号不发。返回新发了几条
 */
export async function 发历史待补通知(db: 库 = prisma): Promise<number> {
  if (!有规矩("导入")) return 0;
  const 数 = await 各人历史待补数(undefined, db);
  const 人们 = await prisma.user.findMany({ where: { id: { in: Object.keys(数) }, active: true }, select: { id: true } });
  let 发 = 0;
  for (const u of 人们) {
    发 += await notify([u.id], { kind: 历史待补通知.kind, title: 历史待补通知.标题(数[u.id]), body: 历史待补通知.正文(数[u.id]), link: 历史待补通知.链接, key: 历史待补通知.键 });
  }
  return 发;
}

/** 外贸线的销售负责人们（EntMember.line = 外贸、业务角色含 sales；line 空 = 两边都做的不算；负责人不带销售角色的不进待办，同 e577/q3.mjs isSales） */
async function 外贸负责人们(db: Pick<Prisma.TransactionClient, "entMember">, ids: readonly string[]): Promise<Set<string>> {
  const 出 = new Set<string>();
  for (const 组 of 分块([...new Set(ids.filter(Boolean))])) {
    for (const m of await db.entMember.findMany({ where: { userId: { in: 组 }, line: 导入待办业务线 }, select: { userId: true, bizRole: true } })) if (m.bizRole.split(",").map((x) => x.trim()).includes("sales")) 出.add(m.userId);
  }
  return 出;
}

/** 公海领取（负责人自己领的）/ 别人转给他 / 别人分配给他：这几条不是「导入时就在他名下」的。同一套判法 导入标记回填、导入标记回填二 共用 */
async function 被换手的(db: Pick<Prisma.TransactionClient, "projectNodeLog" | "entLeadAssign">, 组: readonly { id: string; ownerId: string }[]): Promise<Set<string>> {
  const ids = 组.map((r) => r.id);
  const 痕 = await 看全部(() => db.projectNodeLog.findMany({ where: { projectId: { in: ids }, kind: { in: ["transfer", "pool-claim"] } }, select: { projectId: true, kind: true, userId: true, toOwnerId: true } }));
  const 分配 = await 看全部(() => db.entLeadAssign.findMany({ where: { projectId: { in: ids } }, select: { projectId: true, toUserId: true, byUserId: true } }));
  const 出 = new Set<string>();
  for (const 项 of 组) {
    const o = 项.ownerId;
    if (痕.some((l) => l.projectId === 项.id && l.toOwnerId === o && (l.kind === "pool-claim" ? true : l.userId !== o))) 出.add(项.id); // 公海领取 / 别人转给他
    else if (分配.some((a) => a.projectId === 项.id && a.toUserId === o && a.byUserId !== o && a.byUserId !== "system")) 出.add(项.id);
  }
  return 出;
}

type 承接库 = Pick<Prisma.TransactionClient, "entMember" | "entLeadAssign" | "projectNodeLog" | "customerClaim" | "customer" | "project">;

/**
 * 销售管理「实际承接分发」的人（E-604 四，取代 E-597 五）：三条判据占一就算，不看头衔——
 *   一、被分配过：分配日志（EntLeadAssign，指定分配 / 自动分配都在这张表，way 区分）里当过接手人（toUserId）；
 *   二、从公海领过：线索公海领取（ProjectNodeLog pool-claim，接手人 = coalesce(toOwnerId, userId)；管理者分给别人时 userId 是管理者，不算）或客户公海领取（CustomerClaim.userId）；
 *   三、现在名下有客户和项目：负责的客户（salesOwnerId，没删）和负责的项目（ownerId，没删）都至少有一条。
 * 第三条按字面算，不排除正在判的这批线索及其客户（回填一、回填二同口径；12-01 报数 1,102 批里 3 位纯销管因名下有项目被判为实际承接，即此口径）
 */
export async function 实际承接们(db: 承接库, ids: readonly (string | null)[]): Promise<Set<string>> {
  const 出 = new Set<string>();
  for (const 组 of 分块([...new Set(ids.filter((x): x is string => !!x))])) {
    for (const a of await 看全部(() => db.entLeadAssign.findMany({ where: { toUserId: { in: 组 } }, select: { toUserId: true }, distinct: ["toUserId"] }))) 出.add(a.toUserId);
    // 只认接手人（同已报数脚本 coalesce(toOwnerId, userId)）：有 toOwnerId 的以它为准，管理者从公海分给别人时 userId 是管理者、不算他承接
    for (const l of await 看全部(() => db.projectNodeLog.findMany({ where: { kind: "pool-claim", OR: [{ toOwnerId: { in: 组 } }, { toOwnerId: null, userId: { in: 组 } }] }, select: { userId: true, toOwnerId: true } }))) {
      const 接手 = l.toOwnerId ?? l.userId;
      if (组.includes(接手)) 出.add(接手);
    }
    for (const c of await 看全部(() => db.customerClaim.findMany({ where: { userId: { in: 组 } }, select: { userId: true }, distinct: ["userId"] }))) if (c.userId) 出.add(c.userId);
    const 余 = 组.filter((id) => !出.has(id));
    if (!余.length) continue;
    const 项目们 = await 看全部(() => db.project.findMany({ where: { ownerId: { in: 余 }, deletedAt: null }, select: { ownerId: true } }));
    const 有项目 = new Set(项目们.map((p) => p.ownerId));
    if (!有项目.size) continue;
    for (const c of await 看全部(() => db.customer.findMany({ where: { salesOwnerId: { in: [...有项目] }, deletedAt: null }, select: { salesOwnerId: true } }))) {
      出.add(c.salesOwnerId);
    }
  }
  return 出;
}

/** 这批人里「带销售角色」的（E-604 四）：销售（含兼任）；或销售管理且实际承接分发的。回填一认原创建人、回填二认负责人，两步共用这一处。运行当时的角色（取数时刻现读）。纯管理员 / 其他角色不算 */
export async function 带销售角色们(db: 承接库, ids: readonly (string | null)[]): Promise<Set<string>> {
  const 出 = new Set<string>();
  const 待查管 = new Map<string, string>();
  for (const 组 of 分块([...new Set(ids.filter((x): x is string => !!x))])) {
    for (const m of await db.entMember.findMany({ where: { userId: { in: 组 } }, select: { userId: true, bizRole: true } })) {
      if (带销售角色(m.bizRole)) 出.add(m.userId);
      else if (带销售类角色(m.bizRole)) 待查管.set(m.userId, m.bizRole);
    }
  }
  if (待查管.size) for (const id of await 实际承接们(db, [...待查管.keys()])) 出.add(id);
  return 出;
}

/**
 * 老数据一次性回填。「导入的」（照 e577/q3.mjs 的判定）= 项目在对照表 EntExternalRef（entity = opportunity）或导入记录 EntImportRow（opportunity、create）里，
 * 或项目挂的客户在对照表里（entity = customer，销帮帮全量导入的客户，上面的线索项目是补建 / 自建的），或项目自己带 importBatch。
 * 补建批次（补建批次）的、「公海领取」（负责人自己从公海领的）、「别人分配」（换人留痕 / 线索分配记录里别人把它给了现负责人）的不定类，只写 importedAt。
 * 把还没标过（importedAt 空）的项目写上 importedAt（取项目建档时间）；外贸线负责人名下的再按 创建人 vs 负责人 定 importTodo。dryRun 只数不写。
 * 返回各类条数（非外贸 = 导入的、负责人不在外贸线的，报给总控）。只在启动回填一次里调；之后项目不再自动补标（销售自建的项目不是导入的）
 * 原创建人「带销售角色」= 销售，或实际承接分发的销售管理（E-604 四，取代 E-597 五；判定见 带销售角色们 / 实际承接们）：留原样、单列，不进待认领；不带的才进待认领。
 * 返回里的 取数时刻 = 判定用的角色是这一刻现读的（E-608）。
 * 按名单：日志里存的就是这份名单，类只按名单定（名单里的写 importTodo，名单外的——含空跑之后才多出来的——只写 importedAt，不标类），仍带 importedAt 空条件，已写过的不重写
 */
export async function 导入标记回填(opts: { dryRun?: boolean; 按名单?: { 历史待补: readonly string[]; 待认领: readonly string[] } } = {}, db: Pick<Prisma.TransactionClient, "project" | "entMember" | "entExternalRef" | "entImportRow" | "projectNodeLog" | "entLeadAssign" | "customerClaim" | "customer"> = prisma): Promise<{ 取数时刻: string; 导入的: number; 待标: number; 历史待补: number; 待认领: number; 非外贸: number; 创建人销售留原样: number; 名单: { 历史待补: string[]; 待认领: string[]; 创建人销售留原样: string[] } }> {
  const 取数时刻 = new Date(); // E-608：角色取数时刻 = 回填运行当时，空跑输出要写明
  const 项目号 = new Set<string>();
  for (const r of await 看全部(() => db.entExternalRef.findMany({ where: { entity: "opportunity" }, select: { targetId: true } }))) 项目号.add(r.targetId);
  for (const r of await 看全部(() => db.entImportRow.findMany({ where: { entity: "opportunity", kind: "create" }, select: { targetId: true } }))) 项目号.add(r.targetId);
  const 客户号 = new Set((await 看全部(() => db.entExternalRef.findMany({ where: { entity: "customer" }, select: { targetId: true } }))).map((r) => r.targetId));
  const 全 = await 看全部(() => db.project.findMany({ where: { importedAt: null }, select: { id: true, ownerId: true, creatorId: true, customerId: true, createdAt: true, importBatch: true } }));
  const 导入们 = 全.filter((r) => 项目号.has(r.id) || 客户号.has(r.customerId) || !!r.importBatch);
  const 名单史 = new Set(opts.按名单?.历史待补 ?? []), 名单认 = new Set(opts.按名单?.待认领 ?? []);
  const 出 = { 取数时刻: 取数时刻.toISOString(), 导入的: 导入们.length, 待标: 导入们.length, 历史待补: 0, 待认领: 0, 非外贸: 0, 创建人销售留原样: 0, 名单: { 历史待补: [] as string[], 待认领: [] as string[], 创建人销售留原样: [] as string[] } };
  for (const 组 of 分块(导入们)) {
    const 外贸 = await 外贸负责人们(db, 组.map((r) => r.ownerId));
    const 创建人销售类 = await 带销售角色们(db, 组.map((r) => r.creatorId));
    const 被换手 = await 被换手的(db, 组);
    const 分: Record<string, string[]> = { 历史待补: [], 待认领: [], 无: [] };
    for (const r of 组) {
      if (!外贸.has(r.ownerId)) 出.非外贸++; // 含外贸线但不带销售角色的
      const 可定 = r.importBatch !== 补建批次 && 外贸.has(r.ownerId) && !被换手.has(r.id);
      const 创建人销售 = !!r.creatorId && 创建人销售类.has(r.creatorId);
      const 类 = opts.按名单 ? (名单史.has(r.id) ? 导入待办类们.历史待补 : 名单认.has(r.id) ? 导入待办类们.待认领 : null) : 可定 ? 定导入待办类(r, 系统创建人, 创建人销售) : null;
      if (!opts.按名单 && 可定 && !类 && 定导入待办类(r, 系统创建人) === 导入待办类们.待认领) { 出.创建人销售留原样++; 出.名单.创建人销售留原样.push(r.id); } // E-581 四.3：留原样（只写 importedAt）
      分[类 ?? "无"].push(r.id);
    }
    出.历史待补 += 分.历史待补.length;
    出.待认领 += 分.待认领.length;
    出.名单.历史待补.push(...分.历史待补);
    出.名单.待认领.push(...分.待认领);
    if (opts.dryRun) continue;
    // importedAt 取项目建档时间：逐行不同，按行写；一次性，最多几万条
    const 建于 = new Map(组.map((r) => [r.id, r.createdAt]));
    for (const [类, 号们] of Object.entries(分)) {
      for (const id of 号们) await 看全部(() => db.project.updateMany({ where: { id, importedAt: null }, data: { importedAt: 建于.get(id)!, ...(类 === "无" ? {} : { importTodo: 类 }) } }));
    }
  }
  return 出;
}

/** 日志「操作人」说明（E-581 三：看的人别以为服务方账号有管理员权限）。以后脚本动正式库的日志都带这一句 */
export const 操作人说明 = "服务方按客户方批准与指令执行，服务方账号本身没有正式库管理员权限";

/** 回填做过了的记号（Setting）：只做一次，之后销售自建的项目不会被当成导入的补标 */
export const 回填记号key = "enterprise.import_history.backfilled";
/**
 * 回填日志（先日志、后写行）：每次动正式库的日志都存「当次名单」（客户 E-581 一.3：报的每个数存当次名单、注明时刻）。
 * detail 是 SQLite TEXT（JSON 字符串，无长度上限），约 1,100 个 id（约 30KB）一条放得下。
 * recordAudit 自己吞错（日志是旁路）；这里要求「真写进去」：读回确认，没有就抛出 → 不写行、不写记号，下次启动重试
 */
const 回填执行人 = "Becky（服务方）";
const 已有回填日志 = (key: string) => prisma.auditLog.count({ where: { entity: "Setting", entityId: key, userName: 回填执行人 } });
async function 写名单日志(key: string, summary: string, detail: Record<string, unknown>, 错: string): Promise<boolean> {
  if (await 已有回填日志(key)) return false; // 上一轮日志写进去了、只是后面没做完：不重复插
  await recordAudit({ user: { id: "system", name: 回填执行人 }, action: "update", entity: "Setting", entityId: key, summary, detail });
  if (!(await 已有回填日志(key))) throw new Error(错);
  return true;
}
async function 写回填日志(名单: { 历史待补: string[]; 待认领: string[]; 创建人销售留原样: string[] }, 判定时刻: Date, 总条数: number, 取数时刻: string): Promise<boolean> {
  const 历史待补 = 名单.历史待补.length, 待认领 = 名单.待认领.length;
  if (历史待补 + 待认领 === 0) return false;
  return 写名单日志(回填记号key, `导入标记回填：历史待补 ${历史待补}、待认领 ${待认领}（${回填执行人}执行，客户方系统管理员批准，E-577 第四条）`, {
    执行人: 回填执行人,
    操作人说明: 操作人说明,
    批准人: "客户方系统管理员",
    依据指令: "E-577 第四条：577 个留给本人标历史沟通待补、276 个归待认领；E-604 四：带销售角色＝销售，或实际承接分发的销管（被分配过 / 公海领过 / 名下有客户和项目）；E-581 四.3：原创建人带销售角色的留原样",
    角色取数时刻: 取数时刻,
    改前: "无标记",
    改后: { 历史待补, 待认领, 创建人销售留原样: 名单.创建人销售留原样.length, 判定时已写导入时间的条数: 总条数 },
    判定时刻: 判定时刻.toISOString(),
    名单: { 历史待补: 名单.历史待补, 待认领: 名单.待认领, 创建人销售留原样: 名单.创建人销售留原样 },
    备份: "上线部署前 c2 自动备份",
  }, "导入标记回填日志没写进去");
}
/** 日志里存的当次名单（重启补写剩下的行时按它写，不重新计算）；日志缺或名单读不出来 = null */
async function 读回填日志名单(): Promise<{ 历史待补: string[]; 待认领: string[] } | null> {
  const 单 = await 读日志名单原样(回填记号key);
  return Array.isArray(单?.历史待补) && Array.isArray(单?.待认领) ? { 历史待补: 单.历史待补, 待认领: 单.待认领 } : null;
}
/** 第二次回填的日志名单（导入的 / 卡着的）；读不出来 = null */
async function 读回填二日志名单(): Promise<{ 导入: string[]; 卡着: string[] } | null> {
  const 单 = await 读日志名单原样(回填二记号key);
  return Array.isArray(单?.导入的) && Array.isArray(单?.卡着的) ? { 导入: 单.导入的, 卡着: 单.卡着的 } : null;
}
async function 读日志名单原样(key: string): Promise<Record<string, unknown> | null | undefined> {
  const 行 = await prisma.auditLog.findFirst({ where: { entity: "Setting", entityId: key, userName: 回填执行人 }, orderBy: { at: "asc" }, select: { detail: true } });
  try { return JSON.parse(行?.detail ?? "null")?.名单; } catch { return null; }
}

/** 服务启动时排着跑（instrumentation.ts）；库里有记号就不再跑，同一进程只跑一次，出错下次启动再试。只企业版 */
const g = globalThis as unknown as { __entImportMarkFill?: Promise<number> };
/** 启动回填的总开关（12-01）：环境变量 CRM_IMPORT_BACKFILL=1 才跑，默认不跑。关着时 一次 / 二一次 直接返回 0，不写项目行、不写日志、不写记号（以后打开还能跑一次） */
export const 回填开关环境变量 = "CRM_IMPORT_BACKFILL";
export function 回填开关开着(): boolean {
  return process.env[回填开关环境变量] === "1";
}
export function 导入标记回填一次(): Promise<number> {
  if (!回填开关开着()) return Promise.resolve(0);
  g.__entImportMarkFill ??= (async () => {
    if (!有规矩("导入") || (await getSetting<string>(回填记号key))) return 0;
    // 先日志、后写行：先空跑算出名单、写日志并读回确认，再按这份名单写行（日志名单 = 实际写入；空跑之后才多出来的导入不在名单里，只写 importedAt）。
    // 日志没真写进去（recordAudit 吞错）→ 整段抛出、行没动、记号没写、下次启动重试。重启时已有日志就按日志里的名单补写剩下的行（不重新计算）
    let 名单: { 历史待补: string[]; 待认领: string[] };
    let 有日志 = false;
    if (await 已有回填日志(回填记号key)) {
      const 存 = await 读回填日志名单();
      if (!存) throw new Error("导入标记回填日志里的名单读不出来");
      名单 = 存; 有日志 = true;
    } else {
      const 判定时刻 = new Date();
      const 空 = await 导入标记回填({ dryRun: true });
      名单 = 空.名单;
      有日志 = await 写回填日志(空.名单, 判定时刻, 空.待标, 空.取数时刻);
    }
    const r = await 导入标记回填({ 按名单: 名单 });
    if (r.待标 > 0 || 有日志) {
      // 一次性提醒：每位负责人一条汇总，靠通知去重键防重发（人数按「本人没记过有效沟通」口径）
      await 发历史待补通知().catch((e) => console.error("[导入标记] 历史待补通知没发出去，不影响回填", e));
    }
    await setSetting(回填记号key, new Date().toISOString());
    return r.待标;
  })()
    .catch((e) => {
      g.__entImportMarkFill = undefined;
      console.error("[导入标记] 回填出错，下次再试", e);
      return 0;
    });
  return g.__entImportMarkFill;
}

/** 在职成员里不带销售角色的（EntMember 有行、账号在职、bizRole 不含 sales，不看业务线）：销管、渠道运营、市场管理等。没有成员行 / 已停用的不算（他们名下的老线索不是这次的范围） */
async function 在职非销售们(db: 承接库 & Pick<Prisma.TransactionClient, "user">, ids: readonly (string | null)[]): Promise<Set<string>> {
  const 出 = new Set<string>();
  for (const 组 of 分块([...new Set(ids.filter((x): x is string => !!x))])) {
    const 带 = await 带销售角色们(db, 组); // E-604 四：销售、或实际承接的销管不算「非销售」
    const 成员 = (await db.entMember.findMany({ where: { userId: { in: 组 } }, select: { userId: true, bizRole: true } })).filter((m) => !带.has(m.userId));
    if (!成员.length) continue;
    for (const u of await db.user.findMany({ where: { id: { in: 成员.map((m) => m.userId) }, active: true }, select: { id: true } })) 出.add(u.id);
  }
  return 出;
}

/** 「卡着」只看这个时刻之后建的：存 Setting enterprise.import_stuck_since（迁移补原值 10-31 00:00 北京，同 e577-stuck-list.mjs 的 CUT），见 pending-claim-start.ts */

/**
 * 第二次一次性回填（客户 E-581 四.4 + 六，11-30）：负责人不带销售角色的线索归待认领，两支：
 *   一、导入的（importedAt 有值、importTodo 空、线索阶段还在走、负责人是在职成员且不带销售角色、不是 11-17 补建批次、不是「被换手」的：公海领取 / 别人转给 / 别人分配，同第一次回填的判法）→ importTodo = 待认领，
 *       之后是不是「现在还算待认领」按 导入待认领条件 现算（线索阶段、没结局、不在公海、客户名下没有有效沟通、没推进过节点），市场成员自己建的不是导入的（importedAt 空）不动；
 *   二、「卡着的」（e577-stuck-list.mjs 口径：线索阶段还在走、10-31 之后建、负责人是在职成员且不带销售角色、建档首条有内容、之后负责人没再记过有效沟通），且没被第一支带上 → importTodo = 卡着待认领。
 * 只写没标过的（importTodo 空）。dryRun 只数不写。返回各类条数
 */
export async function 导入标记回填二(opts: { dryRun?: boolean; 按名单?: { 导入: readonly string[]; 卡着: readonly string[] } } = {}, db: Pick<Prisma.TransactionClient, "project" | "entMember" | "projectNodeLog" | "entLeadAssign" | "followUp" | "user" | "customerClaim" | "customer"> = prisma): Promise<{ 取数时刻: string; 导入的: number; 卡着的: number; 卡着其中已是导入的: number; 名单: { 导入: string[]; 卡着: string[] } }> {
  await 设置原值们(待认领起点们key); // 脚本进程直接调用时没经过启动预读：先把起点设置换上
  const 取数时刻 = new Date(); // E-608：角色取数时刻
  const 出 = { 取数时刻: 取数时刻.toISOString(), 导入的: 0, 卡着的: 0, 卡着其中已是导入的: 0, 名单: { 导入: [] as string[], 卡着: [] as string[] } };
  if (opts.按名单) {
    // 日志里存的就是这份名单：按它写（仍带 importTodo 空条件，别人已动过的不覆盖），数照名单
    出.名单 = { 导入: [...opts.按名单.导入], 卡着: [...opts.按名单.卡着] };
    出.导入的 = 出.名单.导入.length; 出.卡着的 = 出.名单.卡着.length;
    if (!opts.dryRun) await 写待认领标记(db, 出.名单.导入, 出.名单.卡着);
    return 出;
  }
  const 卡着起点 = 取卡着起点();
  if (!卡着起点) throw new Error("Setting enterprise.pending_claim_stuck_since 没读到，导入标记回填二先不跑");
  const 卡着建于起点 = 取卡着建于起点();
  if (!卡着建于起点) throw new Error("Setting enterprise.import_stuck_since 没读到，导入标记回填二先不跑");
  const 选 = { id: true, ownerId: true, creatorId: true, customerId: true, createdAt: true, importedAt: true, importBatch: true } as const;
  // 一、导入的
  const 导 = await 看全部(() => db.project.findMany({
    where: { importedAt: { not: null }, importTodo: null, phase: "线索", result: null, pooledAt: null, awaitAssignAt: null, deletedAt: null, OR: [{ importBatch: null }, { importBatch: { not: 补建批次 } }] },
    select: 选,
  }));
  const 一 = new Set<string>();
  const 词 = await 读占位词();
  const 候 = await 看全部(() => db.project.findMany({ where: { phase: "线索", result: null, pooledAt: null, awaitAssignAt: null, deletedAt: null, importTodo: null, createdAt: { gte: 卡着建于起点 } }, select: 选 }));
  for (const 组 of 分块(导)) {
    const 非销人 = await 在职非销售们(db, 组.map((r) => r.ownerId));
    const 非销 = 组.filter((r) => 非销人.has(r.ownerId));
    const 换 = await 被换手的(db, 非销);
    for (const r of 非销) if (!换.has(r.id)) 一.add(r.id);
  }
  出.导入的 = 一.size;
  // 二、卡着的（候选上面已读）
  const 二 = new Set<string>();
  for (const 组 of 分块(候)) {
    const 非销负责人 = await 在职非销售们(db, 组.map((r) => r.ownerId));
    const 小 = 组.filter((r) => 非销负责人.has(r.ownerId));
    if (!小.length) continue;
    const 沟通们 = await 看全部(() => db.followUp.findMany({
      where: { customerId: { in: [...new Set(小.map((r) => r.customerId))] }, deletedAt: null, type: { notIn: [...不是沟通的类型] } },
      select: { id: true, customerId: true, ownerId: true, createdAt: true, type: true, title: true, content: true, projectNode: { select: { node: true, projectId: true, withProjectCreate: true } } },
    }));
    for (const p of 小) {
      const L = 沟通们.filter((f) => f.customerId === p.customerId);
      const 首 = L.filter((f) => (f.projectNode?.projectId === p.id && f.projectNode.withProjectCreate) || (f.ownerId === p.creatorId && Math.abs(f.createdAt.getTime() - p.createdAt.getTime()) < 60000 && (!f.projectNode || f.projectNode.projectId === p.id)))
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0];
      if (!首 || 首.ownerId !== p.ownerId || !是有效沟通(首, 首.projectNode?.node, 词)) continue;
      if (L.some((f) => f.ownerId === p.ownerId && f.id !== 首.id && f.createdAt > 首.createdAt && 是有效沟通(f, f.projectNode?.node, 词))) continue;
      // 判定后新沟通撤标的起点（卡着待认领沟通起点，存 Setting）在建档首条之后；首条在起点之后的不进（会被当成已有新沟通）
      if (首.createdAt >= 卡着起点) continue;
      二.add(p.id);
    }
  }
  出.卡着其中已是导入的 = [...二].filter((id) => 一.has(id)).length;
  for (const id of 一) 二.delete(id);
  出.卡着的 = 二.size;
  出.名单 = { 导入: [...一], 卡着: [...二] };
  if (opts.dryRun) return 出;
  await 写待认领标记(db, 出.名单.导入, 出.名单.卡着);
  return 出;
}
async function 写待认领标记(db: Pick<Prisma.TransactionClient, "project">, 导入: readonly string[], 卡着: readonly string[]) {
  for (const [值, 号们] of [[导入待办类们.待认领, 导入], [导入待办类们.卡着待认领, 卡着]] as const) {
    for (const 组 of 分块(号们)) await 看全部(() => db.project.updateMany({ where: { id: { in: 组 }, importTodo: null }, data: { importTodo: 值 } }));
  }
}

/** 第二次回填做过了的记号（Setting）：新键，不和第一次的 回填记号key 混 */
export const 回填二记号key = "enterprise.import_history.backfilled2";
async function 写回填二日志(名单: { 导入: string[]; 卡着: string[] }, 判定时刻: Date, 取数时刻: string): Promise<boolean> {
  const 导入的 = 名单.导入.length, 卡着的 = 名单.卡着.length;
  return 写名单日志(回填二记号key, `导入标记回填二：负责人不带销售角色的线索归待认领，导入的 ${导入的}、卡着的 ${卡着的}（${回填执行人}执行，客户方系统管理员批准，E-581 四.4、六）`, {
    执行人: 回填执行人,
    操作人说明,
    批准人: "客户方系统管理员",
    依据指令: "E-581 四.4：负责人不带销售角色、不在 11-17 补建批次的导入线索归待认领；E-581 六：卡着的线索里负责人不带销售角色的直接归待认领；E-604 四：带销售角色＝销售，或实际承接分发的销管（被分配过 / 公海领过 / 名下有客户和项目）",
    角色取数时刻: 取数时刻,
    改前: "无标记",
    改后: { 导入的: 导入的, 卡着的: 卡着的 },
    判定时刻: 判定时刻.toISOString(),
    卡着待认领沟通起点: 取卡着起点()?.toISOString() ?? null,
    名单: { 导入的: 名单.导入, 卡着的: 名单.卡着 },
    备份: "上线部署前 c2 自动备份",
  }, "导入标记回填二日志没写进去");
}
const g2 = globalThis as unknown as { __entImportMarkFill2?: Promise<number> };
/** 服务启动时排着跑（instrumentation.ts，排在 导入标记回填一次 之后）：同 导入标记回填一次，新记号；日志先写、读回确认，再写记号 */
export function 导入标记回填二一次(): Promise<number> {
  if (!回填开关开着()) return Promise.resolve(0);
  g2.__entImportMarkFill2 ??= (async () => {
    if (!有规矩("导入") || (await getSetting<string>(回填二记号key))) return 0;
    if (!(await getSetting<string>(回填记号key))) return 0; // 第一次回填没做完（importedAt 还没标）：这次不做、不写记号，下次启动再来
    // 先日志、后写行、最后写记号：先空跑算出两支各多少 + 名单、写日志并读回确认（没写进去就抛出，行和记号都不动），再按这份名单写行。
    // 重启时已有日志就按日志名单补写，不重算
    let 数 = 0;
    if (!(await 已有回填日志(回填二记号key))) {
      const 判定时刻 = new Date();
      const 空 = await 导入标记回填二({ dryRun: true });
      if (空.导入的 + 空.卡着的 > 0) {
        await 写回填二日志(空.名单, 判定时刻, 空.取数时刻);
        const r = await 导入标记回填二({ 按名单: 空.名单 });
        数 = r.导入的 + r.卡着的;
      }
    } else {
      const 存 = await 读回填二日志名单();
      if (!存) throw new Error("导入标记回填二日志里的名单读不出来");
      const r = await 导入标记回填二({ 按名单: { 导入: 存.导入, 卡着: 存.卡着 } });
      数 = r.导入的 + r.卡着的;
    }
    await setSetting(回填二记号key, new Date().toISOString());
    return 数;
  })().catch((e) => {
    g2.__entImportMarkFill2 = undefined;
    console.error("[导入标记二] 回填出错，下次再试", e);
    return 0;
  });
  return g2.__entImportMarkFill2;
}

/* ───── 导入后未沟通即放回公海小标（客户 E-604 三）───── */

/** 小标回填的总开关：环境变量 CRM_POOL_TAG_BACKFILL=1 才让 导入未沟通放回标回填 写库，默认不写（同 CRM_IMPORT_BACKFILL）；写正式库前要先向客户报数和名单 */
/** 小标上线时刻存 Setting enterprise.import_tag_since（迁移补原值 北京 12-01 15:39）：回填只补这之后漏打的放回；读不到 = 回填不补打任何一条 */
export const 小标回填开关环境变量 = "CRM_POOL_TAG_BACKFILL";

/**
 * 「导入的线索」共用判定（小标打标、小标回填用）：项目自己 importedAt 有值，或 项目 / 其客户在对照表 EntExternalRef、导入记录 EntImportRow（create）里有导入来源记录。
 * 不依赖 importedAt：c2 上 importedAt 的启动回填没开（CRM_IMPORT_BACKFILL），全空。客户是导入的，客户名下系统补建的项目（潜客培育）也算。
 * 每段 400 个项目：对照表、导入记录各一句 IN（项目号 + 客户号合在一句里，不逐条）。返回算导入的项目号
 */
export async function 导入的项目们(db: Pick<Prisma.TransactionClient, "entExternalRef" | "entImportRow">, 项目们: readonly { id: string; customerId: string; importedAt?: Date | null }[]): Promise<Set<string>> {
  const 出 = new Set<string>();
  const 待查 = 项目们.filter((p) => (p.importedAt ? (出.add(p.id), false) : true));
  for (const 组 of 分块(待查)) {
    const 项目号 = new Set(组.map((p) => p.id)), 客户号 = new Set(组.map((p) => p.customerId));
    const 命中项目 = new Set<string>(), 命中客户 = new Set<string>();
    const 记 = (r: { entity: string; targetId: string }) => { if (r.entity === "opportunity") 命中项目.add(r.targetId); else 命中客户.add(r.targetId); };
    const 目标 = [...项目号, ...客户号];
    for (const r of await 看全部(() => db.entExternalRef.findMany({ where: { entity: { in: ["opportunity", "customer"] }, targetId: { in: 目标 } }, select: { entity: true, targetId: true } }))) 记(r);
    for (const r of await 看全部(() => db.entImportRow.findMany({ where: { entity: { in: ["opportunity", "customer"] }, kind: "create", targetId: { in: 目标 } }, select: { entity: true, targetId: true } }))) 记(r);
    for (const p of 组) if (命中项目.has(p.id) || 命中客户.has(p.customerId)) 出.add(p.id);
  }
  return 出;
}

/**
 * 这批放回公海的项目里，哪些该带「导入后未沟通即放回」小标：导入的（项目 importedAt 有值，或项目 / 客户在导入对照表、导入记录里，见 导入的项目们）线索阶段项目，
 * 且放回的人（pool-release 留痕上的原负责人）在这位客户名下一条有效沟通都没记过（记录人 = 他本人、过 是有效沟通，同 历史待补集合 的口径，任何时候、挂哪条项目都算）。
 * 原负责人从留痕取：放回时负责人已清空。只读，不写库
 */
async function 该带小标的(db: Pick<Prisma.TransactionClient, "project" | "projectNodeLog" | "followUp" | "setting">, 项目们: readonly { id: string; customerId: string; pooledAt: Date }[], 只认入池时刻 = false): Promise<string[]> {
  const 出: string[] = [];
  // 用传进来的库读（放回公海在事务里调；用全局 prisma 会在 SQLite 上等事务持的写锁到超时）
  const 词 = await 读占位词(db);
  const 小标上线 = 只认入池时刻 ? 取小标上线时刻() : null;
  for (const 组 of 分块(项目们)) {
    const 留痕 = await 看全部(() => db.projectNodeLog.findMany({
      where: { projectId: { in: 组.map((p) => p.id) }, kind: "pool-release" },
      select: { projectId: true, fromOwnerId: true, userId: true, at: true, reason: true }, orderBy: { at: "desc" },
    }));
    const 放的 = new Map<string, { fromOwnerId: string | null; userId: string; reason: string | null }>();
    // 回填（只认入池时刻）：只认时刻 = 这个项目现在 pooledAt 的那条留痕；更早一轮手动放回、这次是别的路径进公海的不算
    const 入池 = new Map(组.map((p) => [p.id, p.pooledAt.getTime()]));
    // 回填另外只认小标上线之后的放回：上线前的放回按客户口径不带标、不补打
    for (const l of 留痕) if (!放的.has(l.projectId) && (!只认入池时刻 || (l.at.getTime() === 入池.get(l.projectId) && !!小标上线 && l.at.getTime() >= 小标上线.getTime()))) 放的.set(l.projectId, l);
    // 手动放回才算：系统（超时回收）、离职交接放进来的不标
    const 手动 = 组.filter((p) => { const l = 放的.get(p.id); return !!l?.fromOwnerId && l.userId !== 系统操作人 && l.userId !== 历史分析留痕人 && !(离职理由们.includes(l.reason ?? "")); });
    if (!手动.length) continue;
    const 跟过 = new Set<string>();
    const 沟通们 = await 看全部(() => db.followUp.findMany({
      where: {
        customerId: { in: [...new Set(手动.map((p) => p.customerId))] }, ownerId: { in: [...new Set(手动.map((p) => 放的.get(p.id)!.fromOwnerId!))] },
        deletedAt: null, type: { notIn: [...不是沟通的类型] }, NOT: { title: { startsWith: 同号标题 } },
      },
      select: { customerId: true, ownerId: true, type: true, title: true, content: true, projectNode: { select: { node: true } } },
    }));
    for (const f of 沟通们) if (是有效沟通(f, f.projectNode?.node, 词)) 跟过.add(`${f.customerId}|${f.ownerId}`);
    for (const p of 手动) if (!跟过.has(`${p.customerId}|${放的.get(p.id)!.fromOwnerId}`)) 出.push(p.id);
  }
  return 出;
}

/**
 * 放回公海那一刻、同一笔事务里调（项目放回、客户放回带着项目进公海；在 记转让 pool-release 之后）：满足条件的写 poolTagAt = 放回时刻（= pooledAt）。返回标了哪些。
 * 只企业版；不是导入的、不是线索阶段、放回的人记过有效沟通的不标
 */
export async function 标导入未沟通放回(tx: Prisma.TransactionClient, 项目ids: readonly string[], 放回时刻: Date): Promise<string[]> {
  if (!有规矩("导入") || !项目ids.length) return [];
  const 候选: { id: string; customerId: string; pooledAt: Date }[] = [];
  for (const 组 of 分块(项目ids)) {
    const 线索 = await 看全部(() => tx.project.findMany({ where: { id: { in: 组 }, phase: "线索" }, select: { id: true, customerId: true, importedAt: true } }));
    const 导入 = await 导入的项目们(tx, 线索);
    候选.push(...线索.filter((p) => 导入.has(p.id)).map((p) => ({ id: p.id, customerId: p.customerId, pooledAt: 放回时刻 })));
  }
  const 标 = await 该带小标的(tx, 候选);
  for (const 组 of 分块(标)) await 看全部(() => tx.project.updateMany({ where: { id: { in: 组 } }, data: { poolTagAt: 放回时刻 } }));
  return 标;
}

/**
 * 只补上线后漏打的；上线前的放回按客户口径不带标、不补打（入池留痕时间 < 小标上线时刻 的不补）。
 * 历史已放回的补标（默认不跑）：现在在项目公海里（pooledAt 有值）、导入的线索阶段项目，入池时刻那条 pool-release 是手动放回、原负责人没记过有效沟通的，
 * 写 poolTagAt = pooledAt。dryRun 只数、给名单；非 dryRun 要 CRM_POOL_TAG_BACKFILL=1 才写（没开返回 { 开关: false } 不写）。可重跑：已标的（poolTagAt = pooledAt）不重复写
 */
export async function 导入未沟通放回标回填(opts: { dryRun?: boolean } = {}, db: Prisma.TransactionClient | typeof prisma = prisma): Promise<{ 开关: boolean; 候选: number; 该标: number; 已标: number; 名单: string[] }> {
  await 设置原值们(待认领起点们key); // 同上：先换上小标上线时刻
  const 线索们 = await 看全部(() => db.project.findMany({ where: { phase: "线索", pooledAt: { not: null }, deletedAt: null }, select: { id: true, customerId: true, pooledAt: true, poolTagAt: true, importedAt: true } }));
  const 导入 = await 导入的项目们(db as Prisma.TransactionClient, 线索们);
  const 全 = 线索们.filter((p) => 导入.has(p.id));
  const 已标 = new Set(全.filter((p) => p.poolTagAt && p.pooledAt && p.poolTagAt.getTime() === p.pooledAt.getTime()).map((p) => p.id));
  const 该 = await 该带小标的(db as Prisma.TransactionClient, 全.map((p) => ({ id: p.id, customerId: p.customerId, pooledAt: p.pooledAt! })), true);
  const 名单 = 该.filter((id) => !已标.has(id));
  const 开关 = process.env[小标回填开关环境变量] === "1";
  if (!opts.dryRun && 开关 && 名单.length) {
    const 时刻 = new Map(全.map((p) => [p.id, p.pooledAt!]));
    for (const id of 名单) await 看全部(() => db.project.updateMany({ where: { id }, data: { poolTagAt: 时刻.get(id)! } }));
  }
  return { 开关, 候选: 全.length, 该标: 该.length, 已标: 已标.size, 名单 };
}
