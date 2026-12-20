/**
 * 企业版「按组织架构看客户」（2026-10-24，规则开关 规则.按组织看客户）。
 *
 * 和团队版业务员限定共用一层（lib/team-scope.ts 的 加上限定），这里只回答「这个请求的人看得到、改得到谁负责的客户」：
 *   - 总管理（业务角色 director，11-01 起不看账号 ADMIN）：看全部，不限定；没设业务角色的只看公海；
 *   - 管理员（admin，11-01 晚）：看全部，但带 只读 —— lib/team-scope.ts 加上限定 每条写都拒；
 *   - 管理员设了业务线（11-02）：同样带 只读，但只看这条线（line-viewer.ts），规则开不开都一样；
 *   - 规则「按组织看客户」关着：照旧不限定，但没设业务角色的照样只看公海、管理员照样只读（QA #2：没设业务角色 = 没权限）；
 *   - 其余：**改** = 自己 + 实线下属（直属上级链往下整条）负责的客户 + 公海；
 *     **看** = 改的范围 + 虚线下属和他们的实线下属负责的客户——虚线上级只能看，不能改、不能转，
 *     那些客户下面也不能新建任何东西（跟进也不行，和团队版互看「能加跟进」不同）。
 *
 * 认人：企业版是网页（自部署），按请求认——读 crm_session 这张会话票（同 lib/auth.ts，那边带 next/headers 顶层 import，
 * 测试里用不了，这里自己验）。MCP 这类不走 cookie 的入口用 以谁的身份() 包住。
 *   - 没有请求（定时任务、启动时）= 不限定：后台本来就要看全部；
 *   - 有请求但没登录 / 票不对 / 人停用了 = 只看公海（这种请求页面会跳登录，这里只是别漏）。
 *
 * 缓存 10 秒，按会话票分开；到期先用旧的、后台再认一次——理由同 team-scope 现在的限定：
 * 这一句常落在交互式事务里，SQLite 只开一个连接，现查要等事务放连接。改组织、拨开关后 忘掉企业版范围()。
 *
 * 多进程（11-16 用满 4 核）：忘掉企业版范围() 同时把跨进程纪元加一（scope-epoch.ts，数据目录里一个文件的大小），
 * 每个进程用缓存前比一下纪元，变了就整个清掉、现算——「过期先给旧的」只在纪元没变时才有。
 * 只读通道开着时范围在只读通道上算（不带限定、只能查）：不等写连接上开着的事务，纪元一变正好在事务里的请求也不会卡住。
 */
import { 全进程上下文 } from "@/lib/process-als";
import { jwtVerify } from "jose";
import type { PrismaClient } from "@/generated/prisma";
import { readSecret } from "@/lib/secret";
import { 看得到, type 限定, type 公海回避, type 条线建的读, type 创建人客户读 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 创建人算市场成员 } from "./creator-market";
import { 回收站副手键, 只看某人键, 系统管理员标记键, 填组织设置, 建组织, 全部下级, 实线隔级下属, 管理员类别们of, type 组织 } from "./org-core";
import { 按线范围of, 按线项目, 按线客户, 条线范围of, 本线建的项目条件, 本线建的客户条件, type 按线范围 } from "./line-viewer";
import { 规则, 开关值开着 } from "./rules";
import { 市场部门key, 市场成员key, 市场成员们, 市场相关客户, 市场只读话, 规整市场部门 } from "./market";
import { 视图票, 验视图票, 会话时刻, 切换视图开着 } from "./view-as";
import { 统计未收窄中 } from "./coach-scope-stats";
import { 教练范围开关key, 教练范围名单key, 填教练范围, 教练范围人们, 教练结项修正 } from "./coach-scope";
import { 取已结项转手, 忘掉已结项转手缓存 } from "./coach-scope-closed";
import { 市场管理看的下级, 兼看全部, 兼读全部, 教练看全部, 是兼教练, 是兼管理员, 能看全部, 只读角色, 只读话of, 只看的人, 只看某人话, 没设业务角色 } from "./permissions";
import { 客户单, 项目单, 单已合并 } from "./merge-kinds";
import { 写集合of, 条线并市管, 停用直属下属们 } from "./offboard-scope";
import { 市管建仅带 } from "./market-built-scope";
import { 读纪元, 加纪元 } from "./scope-epoch";
import { 本线放开的线, 本线放开条件 } from "./await-assign-open";
import { 读通道不限定 } from "@/lib/read-pool";
import { 冷却起点 } from "./pool-cooldown";

/** lib/auth.ts 的 COOKIE */
const 会话票 = "crm_session";
export const 虚线只读话 = "这是虚线下属的客户：只能看，不能改、不能转";
/** 虚线下属和市场成员相关（10-31）两样都有时：挡下那一句不说死是哪一样 */
/** 只因为进了项目组看得到的客户（V3.5.1；11-17 客户定组员能在本项目记沟通） */
export const 组员只读话 = "这是你加入的项目挂着的客户：只能看，不能改；沟通只能记在你已加入的在推项目上；被指定为负责人才能改";
export const 虚线或市场只读话 = "这是虚线下属或市场成员相关的客户：只能看，不能改、不能转";
/**
 * 条线总管理（P-角色-01、P-看-18）：只读的是本线同事负责的、本线同事建的项目挂着的客户（负责人可以不在本线），不是虚线下属。
 * 自己还有虚线下属的、兼市场管理的各说一句，不说死是哪一样
 */
export const 条线只读话 = "这是本线同事负责的客户，或本线同事建的项目挂着的客户：只能看，不能改、不能转";
export const 虚线或条线只读话 = "这是虚线下属、本线同事负责的客户，或本线同事建的项目挂着的客户：只能看，不能改、不能转";
export const 条线或市场只读话 = "这是本线或市场成员相关的客户：只能看，不能改、不能转";
/** 创建人只读（E-602 / F-058）：自己创建、现由别人负责、不在公海的客户，创建人看得到、只能看（任何身份，不单是市场成员） */
/** 兼教练（E-821）改同事的客户被拦：教练给的「看全部」让所有人的客户都读得到，说教练只看，不说虚线 / 市场 / 组员 */
export const 教练同事只读话 = "这是同事负责的客户：销售教练只能看，不能改、不能转";
/** 兼管理员（P-角色-02）：别人负责的只能看；自己负责的按所兼角色能改 */
export const 管理员同事只读话 = "这是同事负责的客户：只能看，不能改、不能转（管理员兼销售 / 销售管理，只能改自己负责的）";
export const 创建人只读话 = "你是这位客户的创建人，只能查看，不能改、不能转";
/** 创建人只读和别的只读（虚线下属、本线、市场、组员）并存时的那一句：不说死是哪一样 */
export const 创建人或同事只读话 = "这是你创建的、或同事负责的客户：只能看，不能改、不能转";
/** 没认出人：只看公海（谁的 id 都不会是这个） */
const 只看公海: 限定 = { 我: ["__无"], 互看: false, 别人的: new Set() };

/**
 * 算范围（纯函数，测试直接用）：null = 看全部。
 * 写 = 自己 + 实线下属；读 = 写 + 每个虚线下属和他的实线下属。读比写多才带 读，不然和普通限定一样
 */
export function 组织范围of(org: 组织, _账号角色: string | null, 我: string): { 写: string[]; 读?: string[]; /** 只因教练名单才多出来的人（不含原范围里本来就有的）：待办 / 计划 / 卡点那几处教练部分另判（team-scope.ts） */ 教练名单?: string[] } | null {
  // 管理员设了业务线：看这条线的成员和下属（看板、复盘的选人框也从这里来），写在 加上限定 那边全拒
  // 兼管理员（P-角色-02）设了业务线的不走这一支（写不是只有自己）：按所兼角色走普通路径，读另并入 本线的人们
  const 按线 = 按线范围of(org, 我);
  if (按线 && !是兼管理员({ id: 我 }, org)) return { 写: [我], 读: 按线.人们 };
  // 11-01 只认业务角色（lib/enterprise/permissions.ts）：账号 ADMIN 不再看全部，总管理看业务角色；没设业务角色 = 只看公海
  if (能看全部({ id: 我 }, org)) return null;
  if (没设业务角色(org, 我)) return { 写: ["__无"] };
  // 管理类成员按自己的业务线过滤下属（外贸只看外贸、内贸只看内贸；自己没设业务线不限，同 业务线放行）
  const 下级 = 全部下级(org, 我);
  const 写 = new Set(写集合of(org, 我));
  const 读 = new Set(写);
  // 经虚线到的人（D-39 只读；E-1228 起含实线下属的虚线下属等混合链）是专门跨线配的，不按业务线滤；写范围上面那一行，只认实线
  for (const x of 下级.经虚线) 读.add(x);
  // 条线总管理（P-角色-01，审核 11-18 权限 P1-1）：看本线成员和实线 / 虚线下属名下的全部（含别线的下属），同详情 能看项目 的 条线范围of；
  // 改照旧只有上面那一圈（本人负责的能编、线内能转让另由各 action 判）
  const 条线 = 条线范围of(org, 我);
  if (条线) for (const x of 条线.人们) 读.add(x);
  if (按线) for (const x of 按线.人们) 读.add(x);
  // 停用的人留在他停用前上级的链里（审核 11-18 权限 P1-12 · 统计 P2-6，M-公海-50）：停用前直属上级是我或我管的人，他名下的我看得到、数得到；
  // 只看——接手走离职交接（P-转-14）。分配候选、接手人、下拉照旧只认在职的（org.成员）
  for (const [离职, 上] of org.离职上级 ?? []) if (写.has(上)) 读.add(离职);
  // 兼教练（E-821）：教练给的看全部——所有人名下的都读得到（只读，写仍只有上面那一圈）；停用的人名下的在 算 里按全部账号补
  // 设了名单的教练（6.3 教练范围收窄）：读只并入名单里的人，不再是所有人；管理员那一半（管理员看全部）不动
  if (兼读全部({ id: 我 }, org)) {
    for (const x of org.成员.keys()) 读.add(x);
    for (const x of org.离职上级?.keys() ?? []) 读.add(x);
  }
  const 教练只因名单: string[] = [];
  for (const x of 教练范围人们(org, 我) ?? []) {
    if (!读.has(x)) 教练只因名单.push(x);
    读.add(x);
  }
  const 带名单 = 教练只因名单.length ? { 教练名单: 教练只因名单 } : {};
  return 读.size > 写.size ? { 写: [...写], 读: [...读], ...带名单 } : { 写: [...写] };
}

/**
 * 客户列表「负责人」筛选框要不要回显这个人（纯函数）：和列表查询（算原）同一口径——列表看得到他名下的就回显，看不到的不回显。
 * 只管框里显示，列表查询和权限校验不动。规则开着：按 组织范围of（null = 看全部）的 读 ?? 写，再加市场的人；
 * 规则关着：不限定，但没设业务角色的只看公海；管理员（只读角色）看全部（设了业务线的按线上的人）；只看某人只认「那个人和自己」
 */
export function 回显可见(org: 组织, 我: string, id: string, 规则开着: boolean): boolean {
  if (!id || id === 我) return true;
  if (只读角色({ id: 我 }, org)) {
    const 线 = 按线范围of(org, 我);
    const 带 = 教练范围人们(org, 我);
    return 线 ? 线.人们.includes(id) : 带 ? 带.has(id) : true;
  }
  const 目标 = 只看的人(org, 我);
  if (目标) return id === 目标;
  if (!规则开着) return !没设业务角色(org, 我);
  const 范围 = 组织范围of(org, null, 我);
  if (!范围) return true;
  if (兼读全部({ id: 我 }, org)) return true;
  if ((范围.读 ?? 范围.写).includes(id)) return true;
  return 市场的人(org, 我, 管理员类别们of(org, 我).has("市场管理"), undefined, undefined).includes(id);
}

const 身份 = 全进程上下文<string>("以谁的身份");

/** 不走 cookie 的入口（MCP 用令牌认人）：这一段里的查询按这个人算范围 */
export function 以谁的身份<T>(userId: string, fn: () => Promise<T>): Promise<T> {
  return 身份.run(userId, async () => await fn());
}

/** 纪：算的时候的跨进程纪元（scope-epoch.ts）；纪元变了这条作废 */
type 缓存项 = { 值: 限定 | null; 到: number; 纪: number };
const g = globalThis as unknown as {
  __企业范围?: Map<string, 缓存项>;
  __企业范围刷新?: Map<string, Promise<限定 | null>>;
  /** 本进程上次看到的纪元 */
  __企业范围纪元?: number;
};
const 缓存 = () => (g.__企业范围 ??= new Map());
const 刷新中 = () => (g.__企业范围刷新 ??= new Map());

function 清本进程() {
  g.__企业范围 = undefined;
  g.__企业范围刷新 = undefined;
  (globalThis as unknown as { __兼教练号码缓存?: Map<string, unknown> }).__兼教练号码缓存?.clear();
  忘掉已结项转手缓存();
}

/**
 * 组织、规则开关、人员改了：别等缓存过期。本进程清掉，别的进程靠纪元（下一次用缓存前发现）。
 * 先加纪元、记下，再清：加和清之间别的进程也加过的，这边清掉之后现算的都在它提交之后，记成看过不会漏
 */
export function 忘掉企业版范围() {
  加纪元();
  g.__企业范围纪元 = 读纪元();
  清本进程();
}

/** 别的进程加过纪元：本进程这份整个作废。返回现在的纪元 */
function 对纪元(): number {
  const 纪 = 读纪元();
  if (g.__企业范围纪元 !== 纪) {
    清本进程();
    g.__企业范围纪元 = 纪;
  }
  return 纪;
}

/**
 * next/headers 只 import 一次：每条查询都动态 import 一回不值；
 * 而且测试里几条查询同时首次 import 时，vitest 的 mock 会有一条拿到真模块（真 cookies() 在请求外抛错 → 当成后台 → 不限定）
 */
let 头: Promise<typeof import("next/headers")> | undefined;

/** 现在这个请求是谁：钥 = 缓存的键；id = null 是有请求但没认出人；"无请求" = 后台 */
async function 是谁(): Promise<{ 钥: string; id: string | null } | "无请求"> {
  const o = 身份.getStore();
  if (o) return { 钥: `u:${o}`, id: o };
  let 票: string | undefined;
  let 视: string | undefined;
  try {
    const { cookies } = await (头 ??= import("next/headers"));
    const c = await cookies();
    票 = c.get(会话票)?.value;
    // 开关关着（CRM_ENT_VIEW_AS=0）连视图票都不读，同 view-as.ts
    视 = 切换视图开着() ? c.get(视图票)?.value : undefined;
  } catch (e) {
    // Next 静态渲染时的「这页要动态」信号带 digest，得原样抛回去
    if (e && typeof e === "object" && "digest" in e) throw e;
    return "无请求";
  }
  if (!票) return { 钥: "无", id: null };
  try {
    const { payload } = await jwtVerify(票, new TextEncoder().encode(readSecret()));
    if (typeof payload.sub !== "string") return { 钥: "无", id: null };
    // 总管理员切换视图（M-权限-08，view-as.ts）：按被看的那个人算范围
    const 看 = 视 ? await 验视图票(视, { sub: payload.sub, ims: 会话时刻(payload.ims) }) : null;
    if (看) return { 钥: `v:${票}:${看.谁}`, id: 看.谁 };
    return { 钥: `t:${票}`, id: payload.sub };
  } catch {
    return { 钥: "无", id: null };
  }
}

/**
 * 这个请求的企业版范围：null = 不限定（规则关着、老板 / 总管理员、后台任务）。
 * 调用方（team-scope 现在的限定）已判过 企业版()
 */
export async function 企业版范围(db: PrismaClient): Promise<限定 | null> {
  const 人 = await 是谁();
  if (人 === "无请求") return null;
  // 统计按未收窄范围算（coach-scope-stats.ts）：先取平时那份；他没在收窄中（开关关着、不是教练、总管理）就直接用，不多算一遍范围；
  // 只有收窄中的教练才另算「不套名单」那一份，缓存键另加后缀、不和收窄的混（A4）
  const 常 = await 取范围(db, 人, false);
  if (!统计未收窄中() || !常 || !常.教练收窄) return 常;
  return 取范围(db, 人, true);
}

async function 取范围(db: PrismaClient, 人: { 钥: string; id: string | null }, 统计: boolean): Promise<限定 | null> {
  const 纪 = 对纪元();
  const 钥 = 统计 ? `${人.钥}:统计` : 人.钥;
  const 现 = 缓存().get(钥);
  if (现 && 现.纪 === 纪 && 现.到 > Date.now()) return 现.值;
  if (现 && 现.纪 === 纪) {
    void 认一次(db, 钥, 人.id, 纪, 统计).catch(() => {});
    return 现.值;
  }
  return 认一次(db, 钥, 人.id, 纪, 统计);
}

function 认一次(db: PrismaClient, 钥: string, id: string | null, 纪: number, 统计 = false): Promise<限定 | null> {
  const 在跑 = 刷新中().get(钥);
  if (在跑) return 在跑;
  const 表 = 刷新中();
  // 只读通道开着就在那上面算（见文件头）；关着照旧用钩子给的 db
  const p = 算(读通道不限定(db) ?? db, id, 统计)
    .then((值) => {
      // 认的过程中被忘掉过（本进程，或别的进程加了纪元、这边已经清过）：结果可能是旧的，不写
      if (g.__企业范围刷新 === 表) {
        const c = 缓存();
        if (c.size > 500) c.clear();
        c.set(钥, { 值, 到: Date.now() + 10_000, 纪 });
      }
      return 值;
    })
    .finally(() => {
      if (表.get(钥) === p) 表.delete(钥);
    });
  表.set(钥, p);
  return p;
}

/** 规则开关的 Setting 值：只有存的是 true 才算开（同 rules.ts 规则开着，这里在钩子里，直接读 db） */
async function 开着(db: PrismaClient, key: string): Promise<boolean> {
  const v = await db.setting.findUnique({ where: { key }, select: { value: true } });
  return 开关值开着(v?.value);
}

async function 算(db: PrismaClient, id: string | null, 统计 = false): Promise<限定 | null> {
  const 旗: { 创建人读?: boolean; 统计不收窄?: boolean; 教练收窄?: boolean } = { 统计不收窄: 统计 };
  const 出 = await 算原(db, id, 旗);
  // 标「收窄中」：统计要不要另算一份看这个（没标的直接用平时那份）
  if (出 && 旗.教练收窄 && !统计) return { ...出, 教练收窄: true, ...(旗.创建人读 ? { 创建人读: true } : {}) };
  // E-846 / E-857：创建人读自己建的项目只对市场成员（权限判定集中在 permissions.ts 创建人算市场成员，这里同一个函数）
  return 出 && 旗.创建人读 ? { ...出, 创建人读: true } : 出;
}

async function 算原(db: PrismaClient, id: string | null, 旗: { 创建人读?: boolean; 统计不收窄?: boolean; 教练收窄?: boolean }): Promise<限定 | null> {
  if (!id) return 只看公海;
  const 规则开着 = await 开着(db, 规则.按组织看客户.key);

  const [users, members, depts, 设的市场部门, 设的市场人, 副手, 只看, 标记, 教练设置们] = await Promise.all([
    db.user.findMany({ select: { id: true, role: true, active: true } }),
    db.entMember.findMany(),
    db.entDept.findMany({ select: { id: true, name: true, parentId: true, sort: true } }),
    db.setting.findUnique({ where: { key: 市场部门key }, select: { value: true } }),
    db.setting.findUnique({ where: { key: 市场成员key }, select: { value: true } }),
    db.setting.findUnique({ where: { key: 回收站副手键 }, select: { value: true } }),
    db.setting.findUnique({ where: { key: 只看某人键 }, select: { value: true } }),
    db.setting.findUnique({ where: { key: 系统管理员标记键 }, select: { value: true } }),
    db.setting.findMany({ where: { key: { in: [教练范围开关key, 教练范围名单key] } }, select: { key: true, value: true } }),
  ]);
  const 我 = users.find((u) => u.id === id);
  if (!我 || !我.active) return 只看公海;
  const org = 填组织设置(建组织(users, members, depts), 副手?.value, 只看?.value, 标记?.value ?? null);
  填教练范围(org, !旗.统计不收窄 && 开关值开着(教练设置们.find((x) => x.key === 教练范围开关key)?.value), 教练设置们.find((x) => x.key === 教练范围名单key)?.value);
  // 已结束项目按结束时的负责人认（coach-scope-closed.ts）：只有名单非空的收窄教练才读，只读他名单相关的、带缓存（T-0550）
  if (教练范围人们(org, id)?.size) org.已结项转手 = await 取已结项转手(db, [...教练范围人们(org, id)!]);
  旗.创建人读 = 创建人算市场成员(org, id);
  旗.教练收窄 = 教练范围人们(org, id) !== null;
  // 管理员（admin）、销售教练（coach）：看全部、写全拒（规则开不开都一样）
  // 兼管理员（P-角色-02）不走这一支：写按所兼角色（自己 + 实线下属，设线时按线滤），读另并入本线（下面 带按线）
  const 兼线 = 是兼管理员({ id }, org) ? 按线范围of(org, id) : null;
  if (只读角色({ id }, org)) {
    const 线 = 按线范围of(org, id);
    const 话 = 只读话of({ id }, org);
    // 设了名单的纯教练（6.3 教练范围收窄）：只看名单里的人现在负责的 + 公海；自己入组的项目挂着的客户照组员看。写照旧全拦（只读）
    const 带 = 线 ? null : 教练范围人们(org, id);
    if (带) {
      return { 我: [id], 本人: id, 读: [id, ...带], ...(带.size ? { 教练名单: [...带], 教练结项: 教练结项修正(org, [...带]) } : {}), 组员客户: await 组员客户of(db, [id]), 互看: false, 别人的: new Set(), 全拦: true, 话, 只读: 话 };
    }
    if (!线) return { 我: null, 互看: false, 别人的: new Set(), 只读: 话 };
    // 设了业务线：按人的那一半走 读 + 市场（看得到客户、raw SQL 回退 Prisma），按标签的那一半走 按线。
    // 组员的客户只认本人进的组（11-24 ②，同 按线 项目那一支只认 按线.本人；原来按整条线的人认，线上同事进组的客户也露）
    const 线并入 = await 并入留下客户(db, 线.人们);
    return {
      我: [id], 本人: id, 读: 线.人们, 市场: 线.人们, ...(线并入.length ? { 市场并入: 线并入 } : {}), 组员客户: await 组员客户of(db, [id]), 按线: { 本人: id, 项目: 按线项目(线), 客户: 按线客户(线) },
      互看: false, 别人的: new Set(), 全拦: true, 话, 只读: 话,
    };
  }
  // 只看某人（V3.5.1 市管特例，规则开不开都算）：业务数据只看 那个人（和自己）是负责人、或是创建人且不在公海的，公海照常；
  // 按人的走 读（负责人）+ 市场（11-04：负责的 + 建的且不在公海），都只读。自己没东西能写（permissions.ts 一律拒），写范围只留自己。
  // 组员只认本人（P-看-19，用户 11-24，照 P-看-08）：自己进了组的项目和挂着的客户看得到（只读，全拦），同详情 能看项目 只看某人那一支认 p.已加入.includes(me.id)；
  // 被盯的那个人进了组、自己没进的照旧不露（组员条件认本人，不认 目标）
  const 目标 = 只看的人(org, id);
  if (目标) {
    const 人们 = [id, 目标];
    const [回避, 组员客户, 并入, 并入项目] = await Promise.all([公海回避of(db, id), 组员客户of(db, [id]), 并入留下客户(db, 人们),
      // 项目这支只按那个人算、不含本人：本人自建的不算（同 看得到的项目 的 市场建 剔本人、同详情 能看项目），否则列表有、点进去 404
      并入留下项目(db, [目标])]);
    const 那些 = await db.customer.findMany({ where: 市场相关客户(人们, 并入), select: { id: true, salesOwnerId: true, channelOwnerId: true, pool: { select: { customerId: true } } } });
    const 别人的 = new Set(那些.filter((c) => !看得到(c, [id])).map((c) => c.id));
    for (const c of 组员客户 ?? []) 别人的.add(c);
    return { 我: [id], 本人: id, 读: 人们, 市场: 人们, ...(并入.length ? { 市场并入: 并入 } : {}), ...(并入项目.length ? { 市场并入项目: 并入项目 } : {}), 组员客户, 互看: false, 别人的, 全拦: true, 话: 只看某人话, ...(回避 ? { 公海回避: 回避 } : {}) };
  }
  // 规则关着：原来一律不限定；11-01 起没设业务角色的照样没权限（只看公海）；
  // 原负责人回避（11-03）规则开不开都算，能看全部的（总管理等）不回避
  if (!规则开着) {
    if (能看全部({ id }, org)) return null;
    const 回避 = await 公海回避of(db, id, 旗.创建人读);
    if (没设业务角色(org, id)) return 回避 ? { ...只看公海, 公海回避: 回避 } : 只看公海;
    return 回避 ? { 我: null, 互看: false, 别人的: new Set(), 公海回避: 回避 } : null;
  }
  const 范围 = 组织范围of(org, 我.role, id);
  if (!范围) return null;
  // 兼教练 / 兼管理员：停用账号名下的客户也读得到（看全部）
  if (兼读全部({ id }, org)) {
    const 全 = new Set([...(范围.读 ?? 范围.写), ...users.map((u) => u.id)]);
    if (全.size > 范围.写.length) 范围.读 = [...全];
  }
  const 回避 = await 公海回避of(db, id, 旗.创建人读);
  const 带回避 = 回避 ? { 公海回避: 回避 } : {};
  // 设了业务线的兼管理员：读另并入 本线的项目 / 客户条件（并入 = 不替换普通那套，待分配本线放开、虚线、离职上级链照常）
  const 带按线 = 兼线 ? { 按线: { 本人: id, 项目: 按线项目(兼线), 客户: 按线客户(兼线), 并入: true } } : {};
  const 类别 = 管理员类别们of(org, id);
  // 市场管理分线索（同 lead-assign 能分配；老板、总管理员上面已经不限定）：线索开着分配时，没分的 + 市场圈（本人 + 实线下属）
  // 负责的都能看能改，不然分出去就看不到、也分不了（F9 10-25；11-05 收窄到市场圈）。客户那条线还是按组织架构
  const 分配开着 = await 开着(db, 规则.线索分配.key);
  const 线索 = 类别.has("市场管理") && 分配开着 ? { 线索全看: true, 线索圈: 范围.写 } : {};
  // 待分配对本线管理放开（P-转-42，用户 11-21 定）：销售管理、条线总管理读得到还在待分配的本线新线索（负责人那格是建的人占着，按下属圈看不到、分不了）。
  // 开关关着不放（X-79：已进待分配的由系统管理员处理）。只放读：写照旧只按 我（team-scope.ts 待分配放开）
  const 放开线 = 分配开着 ? 本线放开的线(org, id) : undefined;
  const 带待分配放开 = 放开线 !== undefined ? { 待分配放开: 本线放开条件(org, 放开线) as Record<string, unknown> } : {};
  const 市场 = 市场的人(org, id, 类别.has("市场管理"), 设的市场部门?.value, 设的市场人?.value);
  // 市场管理（11-05 客户定；E-1226 第二步起下级逐级含虚线，市场管理看的下级）：本人 + 下级建的项目（线索）不管什么状态都看得到，只读；下级不论是不是市场成员
  const 带市场全看 = 类别.has("市场管理") ? { 市场全看: [...(旗.创建人读 ? [id] : []), ...市场管理看的下级(org, id)] } : {};
  // 项目组员（V3.5.1）：加入的项目挂的客户级联看得到、只能看（不改；11-17 起沟通能记在自己已进组的在推项目上，见 lib/project/follow-needs-project.ts）。自己（含实线下属）负责的、公海的不降；
  // 自己负责的项目挂着的也不算只读（被指定为负责人才能编辑，在项目下记沟通）。
  // 只认本人进的组（11-24 ②，P-看-08）：下属、虚线下属、条线成员、停用的下属进组的客户不跟着露，同详情 能看项目 只认 p.已加入.includes(me.id)
  const 写 = 范围.写;
  const 组员只读 = new Set<string>();
  const 组员编号 = await 组员客户编号(db, [id]);
  const 组员的 = 组员编号.length
    ? await db.customer.findMany({
        where: { id: { in: 组员编号 } },
        select: { id: true, salesOwnerId: true, channelOwnerId: true, pool: { select: { customerId: true } }, projects: { where: { deletedAt: null }, select: { ownerId: true } } },
      })
    : [];
  for (const c of 组员的) {
    if (!看得到(c, 写) && !c.projects.some((p) => 写.includes(p.ownerId))) 组员只读.add(c.id);
  }
  const 带组员 = 组员的.length ? { 组员客户: 组员的.length > 组员名单上限 ? null : 组员的.map((c) => c.id) } : {};
  // 条线总管理补「创建人在本线」（P-看-18，用户 11-24）：详情 能看项目 认负责人或创建人在本线（line-viewer.ts 本线的项目），列表原来只按负责人（读）带。项目补本线建的；客户补名下有本线建的项目的，只读（自己负责的项目挂着的不降，同市场那条）。
  // 名单 = 本线建的客户条件（过上限退回的那句）减掉按负责人（读）、公海早看得到的那几位（现库几十位；名下有本线建的项目的客户大多负责人就在本线），
  // 两路挑出来的客户同一批（审查 11-24）：都从 本线建的客户条件 出发，名单不再另带「不进回收站」（回收站里的照退回那句算，列表那边扩展另会滤掉）。
  // 名单不过上限，裸 SQL 快路照走（过上限 有市场只读 让快路走 Prisma，客户条件 那句是全集，OR 起来一样）
  // 市场管理下级建的项目的客户也并进这条路径（P-看-04；E-1293 选 A）：只读，同客户别人的项目不露，沟通正文照 隔级才看得到 遮
  const 条线 = 条线并市管(org, id, 类别.has("市场管理"));
  const 线建只读 = new Set<string>();
  let 带条线: { 条线建的?: 条线建的读 } = {};
  if (条线) {
    const 那些 = await db.customer.findMany({
      where: 本线建的名单条件(条线, 范围.读 ?? 写),
      select: { id: true, salesOwnerId: true, channelOwnerId: true, pool: { select: { customerId: true } }, projects: { where: { deletedAt: null }, select: { ownerId: true } } },
    });
    for (const c of 那些) if (!看得到(c, 写) && !c.projects.some((p) => 写.includes(p.ownerId))) 线建只读.add(c.id);
    带条线 = { 条线建的: { 项目: 本线建的项目条件(条线), 客户: 那些.length > 组员名单上限 ? null : 那些.map((c) => c.id), 客户条件: 本线建的客户条件(条线) } };
  }
  // 创建人只读（E-602 / F-058）：自己创建、现由别人负责（不在自己和下属名下）、不在公海的客户。市场成员那条（市场相关客户）已含创建人，不重复；没设业务角色的在上面已经没权限。名单算好带下来（同组员客户）；过上限是 null，退回按关联写的条件，裸 SQL 快路走回 Prisma
  const 创建只读 = new Set<string>();
  let 带创建: { 创建人客户?: 创建人客户读 } = {};
  if (!市场.includes(id)) {
    const 名单 = await 创建人客户编号(db, id, 范围.读 ?? 写);
    const 自己负责 = 名单.length ? await 名下有负责项目的(db, 名单, 写) : new Set<string>();
    for (const c of 名单) if (!自己负责.has(c)) 创建只读.add(c);
    // 仅 = 只因创建人身份看得到的（去掉同时是组员客户、本线建的）：沟通 / 最近一句按它挡老沟通（customer-follow-feed.ts）
    if (名单.length) 带创建 = { 创建人客户: { 名单: 名单.length > 创建人名单上限 ? null : 名单, 本人: id, 仅: new Set(名单.filter((c) => !自己负责.has(c) && !组员只读.has(c) && !线建只读.has(c))) } };
  }
  if (!兼线 && !范围.读 && !市场.length && !组员只读.size && !线建只读.size && !创建只读.size) return { 我: 写, 本人: id, 互看: false, 别人的: new Set(), ...线索, ...带市场全看, ...带回避, ...带组员, ...带待分配放开, ...带条线 };

  // 只能看的那些客户的编号：新建前、改客户前按这份判（钩子里不能现查）
  const 别人的 = new Set<string>([...组员只读, ...线建只读, ...创建只读]);
  const 读 = 范围.读;
  const 虚线客户 = new Set<string>();
  const 虚线人 = 读 ? 全部下级(org, id).经虚线 : new Set<string>(); let 隔级缓存: Set<string> | null = null; const 隔级实线人 = () => (隔级缓存 ??= 实线隔级下属(org, id));
  if (读) {
    const 那些 = await db.customer.findMany({
      // 企业版不认渠道负责人（11-04，同 team-scope 可见客户）
      // 1211A 速度闸门 B：下面只留「不在公海、负责人不在写范围」的（看得到 = 负责人在写 或 在公海），查询里先滤掉，
      // 约 8.6 万行里只剩约 1.4 万物化成对象（读到全公司时 410ms → 60ms 量级）；循环里仍照 看得到 再判一次，结果集不变
      where: { salesOwnerId: { in: 读.filter((x) => !范围.写.includes(x)) }, pool: null },
      select: { id: true, salesOwnerId: true, channelOwnerId: true, pool: { select: { customerId: true } } },
    });
    // 自己（含实线下属）负责的项目挂着的客户不算只读（P-教练-25：兼教练按所兼角色并集，不比纯销售写得少；同组员、市场那两支）。
    // 读范围可达全公司（约 8.6 万客户），不给客户整批带项目关联：只查「写范围内的人负责的项目」拿客户编号集合再比（审后建议 1）
    const 自己项目客户 = new Set<string>();
    for (const r of await 分段查(范围.写, (段) => db.project.findMany({ where: { ownerId: { in: 段 }, deletedAt: null }, select: { customerId: true } }))) if (r.customerId) 自己项目客户.add(r.customerId);
    // 虚线下属（含其实线下属）负责的那批单独记一份：团队只在这批客户下拦建项目（P-看-01），组员 / 线建 / 创建人 / 市场 / 兼管理员读全员不并入
    for (const c of 那些) {
      if (!看得到(c, 范围.写) && !自己项目客户.has(c.id)) {
        别人的.add(c.id);
        if (虚线人.has(c.salesOwnerId)) 虚线客户.add(c.id);
      }
    }
  }
  const [并入合并, 并入项目合并, 停用建] = 市场.length ? await Promise.all([并入留下客户(db, 市场), 并入留下项目(db, 市场), 停用下级建的(db, 停用直属下属们(org, id))]) : [[], [], { 客户: [], 项目: [] }];
  // 停用下级建的（T-0565 ①）并进同一份并入名单：视同自己建的、已有负责人、不在公海，只读；交接走的不在名单里（②）
  const 并入 = [...new Set([...并入合并, ...停用建.客户])];
  const 并入项目 = [...new Set([...并入项目合并, ...停用建.项目])];
  if (市场.length) {
    // 市场成员相关的客户（11-04 改：负责的 + 建的且不在公海）：看得到、只能看。原来就能动的不降——自己（含实线下属）负责的、公海的，
    // 以及自己负责的项目挂着的客户（在项目下记沟通）都不算只读；只是进了组的照上面组员那条，只读（V3.5.1）
    const 那些 = await db.customer.findMany({
      where: 市场相关客户(市场, 并入),
      select: {
        id: true, salesOwnerId: true, channelOwnerId: true, pool: { select: { customerId: true } },
        projects: { where: { deletedAt: null }, select: { ownerId: true } },
        creator: { select: { userId: true } },
      },
    });
    for (const c of 那些) {
      if (看得到(c, 写)) continue;
      if (c.projects.some((p) => 写.includes(p.ownerId))) continue;
      别人的.add(c.id);
      // 虚线下属（含其实线下属）建的、现归别人的客户：市场管理新看得到，同样不许在它下面直接建项目（和上面负责的那批一致）
      if (c.creator && (虚线人.has(c.creator.userId) || 隔级实线人().has(c.creator.userId))) 虚线客户.add(c.id);
    }
  }
  // 条线总管理的 读 是本线成员（虚线下属另算），加上本线建的那批：不说「虚线下属」（审查 11-24）
  const 线话 = 条线 ? (市场.length ? 条线或市场只读话 : 全部下级(org, id).经虚线.size ? 虚线或条线只读话 : 条线只读话) : null;
  const 原话 = 线话 ?? (读 && 市场.length ? 虚线或市场只读话 : 读 ? 虚线只读话 : 市场.length ? 市场只读话 : 组员只读话);
  // 只因创建人看得到的：只说创建人那句；和别的只读并存才换通用的（别的客户也在 别人的 里，话 对整批说）
  const 只有创建 = 创建只读.size > 0 && !读 && !市场.length && !组员只读.size && !线建只读.size;
  const 话 = 兼线 ? 管理员同事只读话 : 兼看全部({ id }, org) ? (是兼管理员({ id }, org) ? 管理员同事只读话 : 教练同事只读话) : 只有创建 ? 创建人只读话 : 创建只读.size ? 创建人或同事只读话 : 原话;
  return {
    我: 范围.写, 本人: id, 互看: false, 别人的, 全拦: true, 话, ...线索, ...(await 市管建仅带(db, org, id, 类别.has("市场管理"), 线建只读, [组员只读, 创建只读], 市场, 并入)),
    ...(教练看全部({ id }, org) ? { 教练: true, ...(组员编号.length && 是兼教练({ id }, org) ? { 教练已入组客户: new Set(组员编号) } : {}) } : {}),
    ...(虚线客户.size ? { 虚线客户 } : {}),
    ...(读 ? { 读 } : {}),
    ...(范围.教练名单?.length ? { 教练名单: 范围.教练名单, 教练结项: 教练结项修正(org, 范围.教练名单, [...(教练范围人们(org, id) ?? [])]) } : {}),
    ...(市场.length ? { 市场 } : {}),
    ...(并入.length ? { 市场并入: 并入 } : {}),
    ...(并入项目.length ? { 市场并入项目: 并入项目 } : {}),
    ...带市场全看,
    ...带回避,
    ...带组员,
    ...带待分配放开,
    ...带条线,
    ...带按线,
    ...带创建,
  };
}

/**
 * 条线总管理「创建人在本线」那份客户名单挑哪些（P-看-18）：本线建的客户条件（名单过上限退回的那句）里，去掉按负责人（读）、公海早就看得到的。
 * 去掉的那几位 可见客户 那句本来就带，OR 起来和退回那句一样。salesOwnerId 在库里是 NOT NULL（prisma/schema.prisma Customer），
 * notIn 不会因为 NULL NOT IN 算不出真漏掉人；哪天改成可空，这里要补 { salesOwnerId: null } 一支（tests/ent-list-detail-scope.test.ts 两路对拍口径）
 */
export function 本线建的名单条件(条线: Pick<按线范围, "人们">, 读: string[]): Record<string, unknown> {
  return { AND: [本线建的客户条件(条线), { pool: null }, { salesOwnerId: { notIn: 读 } }] };
}

/** 创建人只读名单的上限：同 组员名单上限，再多退回按关联写的条件 */
const 创建人名单上限 = 300;

/**
 * 创建人只读的客户编号（E-602 / F-058）：CustomerCreator 是我、不在公海、没进回收站、负责人不在 读（自己 + 下属 + 虚线）里——
 * 在里面的本来就看得到，公海的按公海规则。db 是底层 defaultClient，所以回收站自己滤。按编号排序，名单稳定
 */
export async function 创建人客户编号(db: PrismaClient, 我: string, 已看: readonly string[]): Promise<string[]> {
  const 行 = await db.customerCreator.findMany({
    where: { userId: 我, customer: { deletedAt: null, pool: { is: null }, salesOwnerId: { notIn: [...已看] } } },
    select: { customerId: true },
    orderBy: { customerId: "asc" },
  });
  return 行.map((r) => r.customerId);
}

/**
 * 名单里「名下有 写 负责的未删项目」的那几位（同组员那支：自己或实线下属负责着项目的客户，在项目下记沟通，不算只读）。
 * 只从 创建只读 / 仅 里减，名单本身不动（名单过上限退回 { creator, pool: null } 时也一致）。db 是底层 defaultClient
 */
async function 名下有负责项目的(db: PrismaClient, 名单: readonly string[], 写: readonly string[]): Promise<Set<string>> {
  const 有 = new Set<string>();
  for (let i = 0; i < 名单.length; i += 500) {
    const 行 = await db.project.findMany({ where: { customerId: { in: 名单.slice(i, i + 500) }, deletedAt: null, ownerId: { in: [...写] } }, select: { customerId: true } });
    for (const r of 行) if (r.customerId) 有.add(r.customerId);
  }
  return 有;
}

/** 组员客户名单的上限：再多 IN 又长、也怕碰 SQLite 参数上限，退回按关联写的子查询 */
const 组员名单上限 = 300;

/** 并入名单的警戒线（同 组员名单上限）：过了就记一条告警，名单仍带上（合并单上没有关联可写子查询，只能 IN 名单，上限见 并入名单硬上限） */
const 并入名单警戒 = 组员名单上限;
/** 并入名单硬上限：再多就 IN 太长、也怕碰 SQLite 参数上限，只留前面这些并告警（现库一位运营几张） */
const 并入名单硬上限 = 2000;

/**
 * 创建的客户 / 项目被销售合并走后，留下的那一条（E-575，P-看-05：「自己创建且不在公海」的口径跟着合并走）：
 * 合并单（kind、没撤回）的 fromCreatorId 是这几位 → intoId，再顺着「留下的又被并走」追到链尾（A 并入 B、B 再并入 C 时落在 C）。
 * 不改 CustomerCreator / Project.creatorId；撤回后合并单状态变了，下次算范围名单里就没有。
 * 不在这里滤公海、回收站：名单走缓存，进公海 / 进回收站 / 恢复都靠读时判（市场相关客户 的 pool is null、市场项目条件 / 看得到的项目 的 pooledAt: null、
 * 软删扩展滤回收站），没有缓存延迟。db 是底层 defaultClient
 */
async function 并入留下(db: PrismaClient, 人们: readonly string[], kind: string): Promise<string[]> {
  if (!人们.length) return [];
  const 起 = await db.entCustomerMerge.findMany({ where: { kind, status: 单已合并, fromCreatorId: { in: [...人们] } }, select: { intoId: true } });
  if (!起.length) return [];
  const 见 = new Set<string>(起.map((m) => m.intoId));
  let 头 = [...见];
  for (let 层 = 0; 层 < 20 && 头.length; 层++) {
    const 下: string[] = [];
    for (let i = 0; i < 头.length; i += 500) {
      const 行 = await db.entCustomerMerge.findMany({ where: { kind, status: 单已合并, fromId: { in: 头.slice(i, i + 500) } }, select: { intoId: true } });
      for (const m of 行) if (!见.has(m.intoId)) { 见.add(m.intoId); 下.push(m.intoId); }
    }
    头 = 下;
  }
  // 被并走的那一端本身也在链里：只留链尾（没再被并走的），中间那些已经并掉、不再单列
  const 并掉 = new Set<string>();
  const 全 = [...见];
  for (let i = 0; i < 全.length; i += 500) {
    const 行 = await db.entCustomerMerge.findMany({ where: { kind, status: 单已合并, fromId: { in: 全.slice(i, i + 500) } }, select: { fromId: true } });
    for (const m of 行) 并掉.add(m.fromId);
  }
  // 先按编号排序再截断：每次算出的名单一样（不依赖查询返回顺序）
  const 尾 = 全.filter((x) => !并掉.has(x)).sort();
  if (尾.length > 并入名单警戒) console.warn(`[范围] 合并后创建人可见的${kind}名单 ${尾.length} 个（警戒 ${并入名单警戒}），${尾.length > 并入名单硬上限 ? `超过 ${并入名单硬上限}、只带前面这些` : "名单照带"}`);
  return 尾.slice(0, 并入名单硬上限);
}

/**
 * 停用（离职）下级建的、还没被离职交接转走的客户 / 项目编号（T-0565 ①②，F-086）：
 * 客户 = 创建人是他、不在回收站、没有「从他转出的离职交接」换负责人记录（CustomerOwnerLog kind = deactivate），再加他建的项目挂着的客户（同样没被交接走）；
 * 项目 = 创建人是他、不在回收站、没有「从他转出、原因是离职交接」的转让痕。公海 / 回收站读时另判（同 并入留下）。db 是底层 defaultClient；按编号排序、过上限截断并告警
 */
export async function 停用下级建的(db: PrismaClient, 人们: readonly string[]): Promise<{ 客户: string[]; 项目: string[] }> {
  if (!人们.length) return { 客户: [], 项目: [] };
  const 客户 = new Set<string>();
  const 项目 = new Set<string>();
  for (const 他 of 人们) {
    const 没交接 = { ownerLogs: { none: { kind: "deactivate", fromOwnerId: 他 } } };
    const 建的客户 = await db.customerCreator.findMany({ where: { userId: 他, customer: { deletedAt: null, ...没交接 } }, select: { customerId: true } });
    for (const r of 建的客户) 客户.add(r.customerId);
    const 建的项目 = await db.project.findMany({
      where: { creatorId: 他, deletedAt: null, logs: { none: { kind: "transfer", fromOwnerId: 他, reason: { startsWith: "离职交接" } } } },
      select: { id: true, customerId: true },
    });
    for (const r of 建的项目) 项目.add(r.id);
    const 项目客户 = [...new Set(建的项目.map((r) => r.customerId))];
    for (let i = 0; i < 项目客户.length; i += 500) {
      const 行 = await db.customer.findMany({ where: { id: { in: 项目客户.slice(i, i + 500) }, deletedAt: null, ...没交接 }, select: { id: true } });
      for (const r of 行) 客户.add(r.id);
    }
  }
  const 出 = (s: Set<string>) => {
    const 全 = [...s].sort();
    if (全.length > 并入名单警戒) console.warn(`[范围] 停用下级建的名单 ${全.length} 个（警戒 ${并入名单警戒}），${全.length > 并入名单硬上限 ? `超过 ${并入名单硬上限}、只带前面这些` : "名单照带"}`);
    return 全.slice(0, 并入名单硬上限);
  };
  return { 客户: 出(客户), 项目: 出(项目) };
}

/** 市场成员创建的客户被销售合并走后留下的那家客户编号（限定.市场并入，并进 市场相关客户） */
export const 并入留下客户 = (db: PrismaClient, 人们: readonly string[]) => 并入留下(db, 人们, 客户单);
/** 市场成员创建的项目被合并走后留下的那个项目编号（限定.市场并入项目，并进 看得到的项目 / 市场项目条件） */
export const 并入留下项目 = (db: PrismaClient, 人们: readonly string[]) => 并入留下(db, 人们, 项目单);

/** 这几位以组员身份（点了同意）加入的项目挂着的客户编号（见 限定.组员客户）；一个都没有回 undefined，查询不多任何条件 */
async function 组员客户of(db: PrismaClient, 人们: string[]): Promise<string[] | null | undefined> {
  const 编号 = await 组员客户编号(db, 人们);
  if (!编号.length) return undefined;
  return 编号.length > 组员名单上限 ? null : 编号;
}

/**
 * 点了同意的这几位所在的、没进回收站的项目挂着的客户编号（去重），= team-scope 组员的客户 那个条件挑出来的客户。
 * 从项目成员出发（8.5 万客户提速第二轮，11-14）：原来写成 Customer WHERE EXISTS(Project … EXISTS(ProjectMember …))，
 * SQLite 把 8.5 万位客户逐位套一遍子查询（19.6 ms，约 1/5 的请求都要算一次范围）；成员表只有几十行，走 userId 索引再按主键找项目，不到 0.1 ms。
 * db 是底层客户端（不过软删扩展）：和原来那句一样，客户进没进回收站都算（项目挂的客户是外键，一定在）。tests/ent-member-scope-from-pm.test.ts 对拍
 */
export async function 组员客户编号(db: PrismaClient, 人们: string[]): Promise<string[]> {
  if (!人们.length) return [];
  const 行 = await db.projectMember.findMany({
    where: { userId: { in: 人们 }, inviteStatus: "JOINED", project: { deletedAt: null } },
    select: { project: { select: { customerId: true } } },
  });
  return [...new Set(行.map((r) => r.project.customerId))];
}

/** 回避名单的上限：再多 NOT IN 又长又慢、也怕碰 SQLite 参数上限（否定条件不能拆批），退回按关联写的条件 */
export const 回避名单上限 = 100;

/**
 * 这个人要回避哪些公海客户和项目（11-03 用户定：原负责人退到公海，他就看不到客户和项目）。
 * E-417 包 2 起只认 Customer.poolPrevOwnerId / Project.poolPrevOwnerId 两列（放进公海时写的「最近一次放进公海的人」，
 * 曾负责、后来转走的不是它；不再从留痕、负责人推算）：
 *   - 客户：在公海、没删、客户列是他（只认客户列，11-27：他只放回了客户名下的某个项目、客户是别人放回的，客户不回避，他能看到、领得到；
 *     领客户整包带走公海项目时不看回避，含他自己放出的项目，X-36；项目照旧藏）
 *   - 项目：没删、项目在公海且项目列是他；或所在客户在公海、没删，客户列是他（客户在公海，下面的项目都算回避）
 * 别人领走客户、项目后自然从名单出来（不在公海就不算）。什么都没有的人回 undefined，查询不多任何条件。
 * 名单（客户 / 项目 id）不超上限就带下来，裸 SQL 快路 NOT IN；过上限是 null，team-scope 退回按列写的条件（回避客户条件 / 回避项目条件，
 * 和这里同一口径，不再有「多挡」和例外）。db 是底层 defaultClient（不过软删扩展），自己带 deletedAt
 */
async function 公海回避of(db: PrismaClient, id: string, 创建人豁免 = false): Promise<公海回避 | undefined> {
  const { 原负责人回避, 一批id数 } = await import("@/lib/project/pool-owner");
  if (!原负责人回避()) return undefined;
  const 起点 = 冷却起点(); // E-978：进公海满 90 天的不回避（名单和按列写的条件同一个起点）
  const 他的客户 = (await db.customer.findMany({ where: { poolPrevOwnerId: id, pool: { is: { at: { gte: 起点 } } }, deletedAt: null }, select: { id: true }, take: 回避名单上限 + 1 })).map((c) => c.id);
  // 他放回的公海项目（只进项目回避，不连带回避所在客户）
  const 他的项目 = await db.project.findMany({
    where: { poolPrevOwnerId: id, pooledAt: { gte: 起点 }, deletedAt: null },
    select: { id: true },
    take: 回避名单上限 + 1,
  });
  const 客户们 = new Set<string>(他的客户);
  const 项目们 = new Set<string>(他的项目.map((p) => p.id));
  // 客户在公海，下面的项目都算回避。名单超上限就退回按列写的条件，不用数全
  // 客户本身超上限（take 只取了前 101 位）时项目名单不完整，不扫、直接 null，走按列写的条件
  const 客户超 = 他的客户.length > 回避名单上限;
  for (let i = 0; !客户超 && i < 他的客户.length && 项目们.size <= 回避名单上限; i += 一批id数) {
    const 行 = await db.project.findMany({ where: { customerId: { in: 他的客户.slice(i, i + 一批id数) }, deletedAt: null }, select: { id: true }, take: 回避名单上限 + 1 });
    for (const r of 行) 项目们.add(r.id);
  }
  if (!客户们.size && !项目们.size) return undefined;
  return {
    本人: id,
    冷却起点: 起点,
    客户: 客户超 ? null : [...客户们],
    项目: 客户超 || 项目们.size > 回避名单上限 ? null : [...项目们],
    // 市场成员创建人自己建的项目：回避只拦领、不拦看（E-855 / E-857），项目那一段（回避项目条件）放过他建的
    ...(创建人豁免 ? { 创建人豁免: true } : {}),
  };
}

/**
 * 按「市场成员相关」放开读的是哪几位（10-31）：市场管理 = 本人 + 下级里的市场成员（11-05 客户定只认直属下级，E-1226 第二步改逐级含虚线，市场管理看的下级；自己也是就带上）；
 * 市场成员、渠运 = 自己；别人 = 空（不放开）。
 * 存的部门设置读不出当没设（按名字带「市场」）；逐人设的（11-01）读不出当没有
 */
export function 市场的人(org: 组织, id: string, 是市场管理: boolean, 存的: string | undefined, 存的人?: string): string[] {
  const 读 = (v: string | undefined) => {
    try {
      return v === undefined ? null : 规整市场部门(JSON.parse(v));
    } catch {
      return null;
    }
  };
  const 成员 = 市场成员们(org, 读(存的), 读(存的人));
  // 渠运（V3.5.1）：纯渠道运营已在 市场成员们（是市场成员of）里；兼销售的按销售算（E-858），不再单独加
  if (是市场管理) {
    const 下 = 市场管理看的下级(org, id);
    return [...成员].filter((x) => x === id || 下.has(x));
  }
  return 成员.has(id) ? [id] : [];
}
