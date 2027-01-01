/**
 * 企业版项目「已开票」勾选（12-15 第三批 A 件；客户 E-331 行 6、E-335 行 22–26、E-337 行 10–11、E-363 四①②；判定稿 A 节）。
 *
 *   - 勾：系统管理员 + 设置「组织架构 → 可标已开票」名单里的人（permissions.ts 能标已开票，不新增角色）。记谁、何时（Project.invoicedById / invoicedAt）
 *   - 看得到的项目都能勾（E-373 ①）：别人名下的、别的团队的也行；看不到的回「不在了」。名单只限系统管理员和财务（E-373 ②，permissions.ts 能进开票名单），
 *     勾的时候按当下再判；名单收回后他之前勾的照旧在项目和历史里
 *   - 日志写清谁勾的、负责人是谁（E-373 ③）：项目详情那一格「变更记录」摆最近几条，负责人打开项目看得到
 *   - 取消：勾后 30 天内财务和系统管理员都能取消，过了 30 天只有系统管理员能取消（permissions.ts 取消已开票不给）。取消后能重新勾，重新起算
 *   - 撤销取消（开票列表撤销条）：只能撤自己刚取消的那一条，原来谁、何时勾的从操作日志里取回（不收界面传的），权限同勾；不重新起算 30 天
 *   - 留痕：勾、取消各写一条操作日志（AuditLog entity Project，action 已开票动作 / 撤回已开票动作），和改项目同一个事务；
 *     客户详情「历史变更」项目块按这两种动作列（customers/[id]/history-data.ts），不另建表
 *   - 勾了就不能做项目合并：两边任一勾了都拦（已开票拦合并），和「已签合同」同一处（project-merge.ts 阶段和钱拦）。客户合并不并项目，不受影响
 *   - 合并确认框里「两个项目都未开票」那条自查照留（E-363 四①：勾了直接拦，没勾的照旧要自查）；老项目不批量补勾
 *   - AI 只能查（agent/query.ts 项目.已开票），不能代勾；导入不开这一列；不做批量勾
 */
import { 改项目们 } from "@/lib/pack-write/project";
import { 查一条操作, 查操作, 记操作 } from "@/lib/pack-write/notice";
import { 事务里读, 读人员 } from "@/lib/pack-read";
import { 查完再写 } from "@/lib/check-then-write";
import { 有规矩 } from "@/lib/house-rules";
import { 权限组织 } from "@/lib/enterprise/org";
import { 视图写拦 } from "@/lib/enterprise/view-as";
import { 能标已开票, 可标已开票的人, 在财务名单, 取消已开票不给, type 谁 } from "@/lib/enterprise/permissions";
import { fmtDateTime } from "@/lib/utils";
import { 看全部, 开票写 } from "@/lib/team-scope";
import { 包库 } from "@/lib/pack-db";
import { 已成交条件 } from "@/packs/finance/lib/invoice-list";
import { 可开票币种, 可开票金额 } from "@/lib/project-core/invoice-amount";
import { 读算法包, 带自定义费用 } from "@/packs/finance/lib/fee-algo";
import { 开票按金额开着, 已开票了, 原勾没填金额, 原勾没填金额话, 费用口径of } from "@/packs/finance/lib/invoiced-state";
import { 金额 } from "@/lib/currency";
import { 结算动作们, 是结算动作, 结算历史文, type 结算可见 } from "@/lib/project-core/settle-words";
import { 已开票撤回天数, 不能标已开票话, 不再是财务话, type 已开票格, type 已开票记录 } from "@/lib/project-core/invoiced-words";

const prisma = 包库("财务");

export { 已开票了, 开票按金额开着, 费用口径of } from "@/packs/finance/lib/invoiced-state";
export { 已开票撤回天数, 不能标已开票话, 不再是财务话, 名单只限财务话, 已开票不能合并, 已开票拦合并, type 已开票格, type 已开票记录 } from "@/lib/project-core/invoiced-words";

type 结果 = { ok: true; 变了: boolean } | { ok: false; error: string };

/** 操作日志的动作名：勾上 / 撤回（AuditTab 动作叫法、历史变更项目块都认这两个） */
export const 已开票动作 = "invoice";
export const 撤回已开票动作 = "invoice-undo";
/** 财务手改可开票金额（E-628，packs/finance/lib/invoice-adjust.ts）：和勾 / 撤回同属「开票」记录，历史变更、变更记录一起列 */
export const 改可开票金额动作 = "invoice-amount";
export const 已开票动作们 = [已开票动作, 撤回已开票动作, 改可开票金额动作] as const;
/** 客户详情「历史变更」项目块、变更记录里一起列的动作：开票的 + 结算的（金额第一刀，settle-words.ts 结算动作们） */
export const 开票和结算动作们 = [...已开票动作们, ...结算动作们] as const;
/** 项目详情那一格「变更记录」摆几条 */
const 记录条数 = 3;
/** 取消后多久内还认撤销：撤销条本身只停几秒（悬停会暂停），过了就照常重新勾 */
const 撤销取消时限毫秒 = 10 * 60_000;


/** 勾的时刻写成「YYYY-MM-DD HH:mm」（按进程时区，生产是北京时间）：历史变更、操作日志摘要里用 */
const 时刻字 = (d: Date) => fmtDateTime(d);

/**
 * 勾 / 取消「已开票」。权限、30 天都在这里判（服务端），界面灰着只是提示。
 * 看得到就能勾（E-373 ①）：事务里先按我的读范围找这个项目（看不到 = 「不在了」），找到了再在 看全部 里写——
 * 别人名下的、别的团队的、虚线下属的都勾得上。看全部 只放开范围：只读拦（只读管理员 / 销售教练）在限定层照旧拦，
 * 只有这一笔已开票的写包在 开票写 里放过（只读管理员里的财务，身份上 能标已开票 已判；教练、非财务只读管理员、只看某人的先被挡掉）。
 * 切换视图这里先显式拦一道（视图写拦，不靠限定层里那道）。
 * 改项目和写操作日志在同一个事务里：日志没写上整笔回滚（留痕是客户要的「进台账」，不能只改不记）
 */
export async function 勾已开票(me: 谁 & { name: string }, projectId: string, 勾: boolean, 现在: Date = new Date(), 全部订单 = false, 恢复 = false): Promise<结果> {
  if (!有规矩("财务")) return { ok: false, error: "已开票只在企业版有" };
  // 去勾选（金额第二刀 D）开着：已开票改按已开票金额算，不再有勾 / 取消；旧列不写
  if (开票按金额开着()) return { ok: false, error: "已开票状态现在按已开票金额算，不再勾选；请填已开票金额" };
  await 视图写拦("Project.invoice");
  const org = await 权限组织();
  // 名单里的人勾不了：只有确实不在写死的开票名单里才说「你已不在开票名单里」；被设只看某人、改成只读角色的回原来那句
  if (勾 && !能标已开票(me, org)) return { ok: false, error: 可标已开票的人(org).includes(me.id) && !在财务名单(me.id, org) ? 不再是财务话 : 不能标已开票话 };
  // 取消：身份先判（不是系统管理员的不读项目），30 天在事务里按库里勾的时刻再判
  const 身份不给 = 勾 ? null : 取消已开票不给(me, org, 现在, 现在, 已开票撤回天数);
  if (身份不给) return { ok: false, error: 身份不给 };
  return 查完再写(async (tx) => {
    // 按读范围找：看不到的（别的团队的、不相干的）和真删了的一样回「不在了」，不露出有这个项目
    // 全部订单 = 财务开票列表进来的（E-593）：越过读范围按 id 找，没删的都找得到；别的入口照旧按读范围
    const 找 = () => 事务里读("财务", "项目", tx).project.findUnique({ where: { id: String(projectId ?? ""), ...(全部订单 ? 已成交条件 : {}) }, select: { id: true, name: true, ownerId: true, currency: true, contractAmount: true, contractCurrency: true, brokerFee: true, otherFee: true, invoiceAmountOverride: true, invoiced: true, invoicedById: true, invoicedAt: true } });
    const p = await (全部订单 ? 看全部(找) : 找());
    if (!p) return { ok: false as const, error: "这个项目已经不在了，刷新看看" };
    if (p.invoiced === 勾) return { ok: true as const, 变了: false };
    if (!勾) {
      const 不给 = 取消已开票不给(me, org, p.invoicedAt, 现在, 已开票撤回天数);
      if (不给) return { ok: false as const, error: 不给 };
    }
    // 撤销取消：这个项目最近一次勾 / 取消必须是我刚做的那条取消
    let 原勾: { 人: string | null; 时刻: Date | null } | null = null;
    if (恢复) {
      const 末 = await 看全部(() => 查一条操作("财务", tx, { where: { entity: "Project", entityId: p.id, action: { in: [已开票动作, 撤回已开票动作] } }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { action: true, userId: true, at: true, detail: true } }));
      if (!勾 || !末 || 末.action !== 撤回已开票动作 || 末.userId !== me.id || 现在.getTime() - 末.at.getTime() > 撤销取消时限毫秒) return { ok: false as const, error: "撤销不了这次取消，刷新看看" };
      const d = JSON.parse(末.detail ?? "{}") as { 原勾的人?: string | null; 原勾的时刻?: string | null };
      原勾 = { 人: d.原勾的人 ?? null, 时刻: d.原勾的时刻 ? new Date(d.原勾的时刻) : null };
    }
    return 看全部(async () => {
      // 条件更新：SQLite 写事务独占，到这里没人能插进来；改到 0 行（别处刚改成目标值）按「没变」回、不重复记日志
      const 改 = await 开票写(() => 改项目们("财务", tx, { id: p.id, invoiced: !勾 }, { invoiced: 勾, invoicedById: 原勾 ? 原勾.人 : 勾 ? me.id : null, invoicedAt: 原勾 ? 原勾.时刻 : 勾 ? 现在 : null }));
      if (!改.count) return { ok: true as const, 变了: false };
      const 名们 = new Map((await 事务里读("财务", "人员", tx).user.findMany({ where: { id: { in: [p.ownerId, ...(!勾 && p.invoicedById ? [p.invoicedById] : []), ...(原勾?.人 ? [原勾.人] : [])] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
      const 负责人 = 名们.get(p.ownerId) ?? "已不在的成员";
      const 原勾的人 = !勾 && p.invoicedById ? 名们.get(p.invoicedById) ?? "已不在的成员" : null;
      // E-373 ③：写清谁勾的（userId / userName）、这个项目负责人是谁（摘要 + 明细 负责人）
      // E-628：勾上那一刻的可开票金额写进日志（公式或手改值，当时的合同金额、居间费、其他费用一并留底）
      const 包 = await 读算法包([p.id], tx);
      const 开 = 可开票金额(带自定义费用(p, 包), 费用口径of(), 包?.算法);
      const 开币 = 可开票币种(p);
      const 开字 = 开.值 === null ? "—" : 金额(开.值, 开币);
      const 括 = [`负责人 ${负责人}`, ...(勾 ? [`可开票金额 ${开字}${开.手改 ? "（已手改）" : ""}`] : []), ...(原勾的人 && p.invoicedAt ? [`原来 ${原勾的人} ${时刻字(p.invoicedAt)} 勾的`] : []), ...(原勾?.人 && 原勾.时刻 ? [`恢复 ${名们.get(原勾.人) ?? "已不在的成员"} ${时刻字(原勾.时刻)} 勾的`] : [])].join("；");
      await 记操作("财务", tx, {
          userId: me.id, userName: me.name, action: 勾 ? 已开票动作 : 撤回已开票动作, entity: "Project", entityId: p.id, at: 现在,
          summary: `项目「${p.name}」${原勾 ? "撤销取消已开票标记" : 勾 ? "标为已开票" : "取消已开票标记"}（${括}）`,
          detail: JSON.stringify(勾 ? { 已开票: true, 负责人: p.ownerId, 可开票金额: 开.值, 已手改: 开.手改, 币种: 开币, 合同金额: p.contractAmount, 居间费: p.brokerFee, 其他费用: p.otherFee, ...(原勾 ? { 恢复: true, 原勾的人: 原勾.人, 原勾的时刻: 原勾.时刻?.toISOString() ?? null } : {}) } : { 已开票: false, 负责人: p.ownerId, 原勾的人: p.invoicedById, 原勾的时刻: p.invoicedAt?.toISOString() ?? null }),
        });
      return { ok: true as const, 变了: true };
    });
  });
}


/**
 * 项目详情 load.ts 用：org 由调用方传（同一次渲染已经读过）。调到这里说明这个项目我看得到（读项目详情 按读范围取的），
 * 看得到就能勾（E-373 ①），不再看写范围。记录：最近几条勾 / 撤回（谁、何时、负责人），负责人打开自己的项目就看得到别人勾的那条（E-373 ③）
 */
export async function 已开票格of(me: 谁, org: Parameters<typeof 能标已开票>[1], p: { id: string; invoiced: boolean; invoicedAt: Date | null; invoicedAmount?: number | null }, 谁勾的: string | null, 现在: Date = new Date()): Promise<已开票格> {
  const 记录 = await 已开票最近记录(p.id);
  // 去勾选开着：状态读已开票金额 > 0，没有勾选框、不给勾 / 取消；旧勾过没填金额的标出来（金额第二刀 D）
  if (开票按金额开着()) {
    return {
      勾了: 已开票了(p, true), 谁: null, 何时: null, 能勾: false, 取消不给: null, 按金额: true,
      ...(原勾没填金额(p, true) ? { 原勾没填金额: 原勾没填金额话 } : {}),
      ...(记录.length ? { 记录 } : {}),
    };
  }
  return {
    勾了: p.invoiced,
    谁: p.invoiced ? 谁勾的 : null,
    何时: p.invoiced && p.invoicedAt ? p.invoicedAt.toISOString() : null,
    能勾: 能标已开票(me, org),
    取消不给: p.invoiced ? 取消已开票不给(me, org, p.invoicedAt, 现在, 已开票撤回天数) : null,
    ...(记录.length ? { 记录 } : {}),
  };
}

/** 这个项目最近几条勾 / 撤回（新的在前）：只读这一个项目的操作日志，调用方已核过看得到这个项目 */
async function 已开票最近记录(projectId: string): Promise<已开票记录[]> {
  const 痕 = await 看全部(() => 查操作("财务", prisma, {
    where: { entity: "Project", entityId: projectId, action: { in: [...已开票动作们] } },
    orderBy: [{ at: "desc" }, { id: "desc" }], take: 记录条数, select: { id: true, at: true, userId: true, userName: true, action: true, detail: true },
  }));
  if (!痕.length) return [];
  const ids = new Set<string>();
  for (const a of 痕) for (const x of [a.userId, ...已开票明细人(a.detail)]) if (x) ids.add(x);
  const 名 = new Map((await 看全部(() => 读人员("财务").user.findMany({ where: { id: { in: [...ids] } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
  const 叫 = (id: string | null) => (id ? 名.get(id) ?? null : null);
  return 痕.map((a) => {
    const { 文, 因 } = 已开票历史文(a, 叫);
    return { id: a.id, 何时: a.at.toISOString(), 谁: 叫(a.userId) ?? a.userName ?? "已不在的成员", 文, 因 };
  });
}

/** 勾 / 撤回那条明细里记的人（负责人、原勾的人）：要一起查名字（history-data.ts 历史变更也用） */
export function 已开票明细人(detail: string | null): string[] {
  try {
    const v: unknown = detail ? JSON.parse(detail) : null;
    if (!v || typeof v !== "object") return [];
    const o = v as { 负责人?: unknown; 原勾的人?: unknown };
    return [o.负责人, o.原勾的人].filter((x): x is string => typeof x === "string");
  } catch {
    return [];
  }
}

/** 历史变更项目块那一行的文字（history-data.ts、项目详情变更记录用）：勾上 / 撤回；因 = 负责人（E-373 ③，老记录没记就不写）、撤回带原来谁何时勾的 */
export function 已开票历史文(a: { action: string; detail: string | null }, 叫: (id: string | null) => string | null, 结算看?: 结算可见): { 文: string; 因: string[] } {
  if (是结算动作(a.action)) return 结算历史文(a, 叫, 结算看);
  let 原: { 负责人?: string | null; 原勾的人?: string | null; 原勾的时刻?: string | null; 可开票金额?: number | null; 已手改?: boolean; 币种?: string; 改前?: number | null; 改后?: number | null; 改后已手改?: boolean; 原因?: string; 恢复?: boolean } = {};
  try { 原 = a.detail ? JSON.parse(a.detail) : {}; } catch { /* 明细坏了只写动作 */ }
  const 负责 = typeof 原.负责人 === "string" ? [`负责人 ${叫(原.负责人) ?? "已不在的成员"}`] : [];
  const 币 = typeof 原.币种 === "string" ? 原.币种 : undefined;
  const 钱 = (v: number | null | undefined) => (typeof v === "number" ? 金额(v, 币) : "—");
  if (a.action === 改可开票金额动作) {
    return { 文: 原.改后已手改 === false ? "恢复按公式算可开票金额" : "手改可开票金额", 因: [`改前 ${钱(原.改前)}，改后 ${钱(原.改后)}`, ...(原.原因 ? [`原因：${原.原因}`] : []), ...负责] };
  }
  const 人 = 原.原勾的人 ? 叫(原.原勾的人) ?? "已不在的成员" : null;
  if (a.action === 已开票动作) return { 文: 原.恢复 ? "撤销取消已开票标记" : "标为已开票", 因: [...负责, ...(原.可开票金额 !== undefined ? [`可开票金额 ${钱(原.可开票金额)}${原.已手改 ? "（已手改）" : ""}`] : []), ...(原.恢复 && 人 && 原.原勾的时刻 ? [`原来 ${人} ${时刻字(new Date(原.原勾的时刻))} 勾的`] : [])] };
  return { 文: "取消已开票标记", 因: [...负责, ...(人 && 原.原勾的时刻 ? [`原来 ${人} ${时刻字(new Date(原.原勾的时刻))} 勾的`] : [])] };
}
