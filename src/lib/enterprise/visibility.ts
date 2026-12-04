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
import { 回收站副手键, 只看某人键, 系统管理员标记键, 填组织设置, 建组织, 实线下属, 虚线下属, 管理员类别们of, type 组织 } from "./org-core";
import { 按线范围of, 按线项目, 按线客户, 条线范围of, 本线建的项目条件, 本线建的客户条件, type 按线范围 } from "./line-viewer";
import { 规则, 开关值开着 } from "./rules";
import { 市场部门key, 市场成员key, 市场成员们, 市场相关客户, 市场只读话, 规整市场部门 } from "./market";
import { 视图票, 验视图票, 会话时刻, 切换视图开着 } from "./view-as";
import { 教练看全部, 能看全部, 只读角色, 只读话of, 只看的人, 只看某人话, 没设业务角色, 业务线放行 } from "./permissions";
import { 客户单, 项目单, 单已合并 } from "./merge-kinds";
import { 读纪元, 加纪元 } from "./scope-epoch";
import { 本线放开的线, 本线放开条件 } from "./await-assign-open";
import { 读通道不限定 } from "@/lib/read-pool";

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
export const 创建人只读话 = "你是这位客户的创建人，只能查看，不能改、不能转";
/** 创建人只读和别的只读（虚线下属、本线、市场、组员）并存时的那一句：不说死是哪一样 */
export const 创建人或同事只读话 = "这是你创建的、或同事负责的客户：只能看，不能改、不能转";
/** 没认出人：只看公海（谁的 id 都不会是这个） */
const 只看公海: 限定 = { 我: ["__无"], 互看: false, 别人的: new Set() };

/**
 * 算范围（纯函数，测试直接用）：null = 看全部。
 * 写 = 自己 + 实线下属；读 = 写 + 每个虚线下属和他的实线下属。读比写多才带 读，不然和普通限定一样
 */
export function 组织范围of(org: 组织, _账号角色: string | null, 我: string): { 写: string[]; 读?: string[] } | null {
  // 管理员设了业务线：看这条线的成员和下属（看板、复盘的选人框也从这里来），写在 加上限定 那边全拒
  const 按线 = 按线范围of(org, 我);
  if (按线) return { 写: [我], 读: 按线.人们 };
  // 11-01 只认业务角色（lib/enterprise/permissions.ts）：账号 ADMIN 不再看全部，总管理看业务角色；没设业务角色 = 只看公海
  if (能看全部({ id: 我 }, org)) return null;
  if (没设业务角色(org, 我)) return { 写: ["__无"] };
  // 管理类成员按自己的业务线过滤下属（外贸只看外贸、内贸只看内贸；自己没设业务线不限，同 业务线放行）
  const 线上 = (x: string) => 业务线放行(org, 我, { ownerId: x });
  const 写 = new Set([我, ...[...实线下属(org, 我)].filter(线上)]);
  const 读 = new Set(写);
  // 虚线下属（D-39 只读）是专门跨线配的，不按业务线滤
  for (const d of 虚线下属(org, 我)) for (const x of [d, ...实线下属(org, d)]) 读.add(x);
  // 条线总管理（P-角色-01，审核 11-18 权限 P1-1）：看本线成员和实线 / 虚线下属名下的全部（含别线的下属），同详情 能看项目 的 条线范围of；
  // 改照旧只有上面那一圈（本人负责的能编、线内能转让另由各 action 判）
  const 条线 = 条线范围of(org, 我);
  if (条线) for (const x of 条线.人们) 读.add(x);
  // 停用的人留在他停用前上级的链里（审核 11-18 权限 P1-12 · 统计 P2-6，M-公海-50）：停用前直属上级是我或我管的人，他名下的我看得到、数得到；
  // 只看——接手走离职交接（P-转-14）。分配候选、接手人、下拉照旧只认在职的（org.成员）
  for (const [离职, 上] of org.离职上级 ?? []) if (写.has(上)) 读.add(离职);
  // 兼教练（E-821）：教练给的看全部——所有人名下的都读得到（只读，写仍只有上面那一圈）；停用的人名下的在 算 里按全部账号补
  if (教练看全部({ id: 我 }, org)) {
    for (const x of org.成员.keys()) 读.add(x);
    for (const x of org.离职上级?.keys() ?? []) 读.add(x);
  }
  return 读.size > 写.size ? { 写: [...写], 读: [...读] } : { 写: [...写] };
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
  // 兼教练可见号码的 3 秒缓存（coach-union-phone.ts）跟范围一起清：组织、规则、人员改了别等它过期
  (globalThis as unknown as { __兼教练号码缓存?: Map<string, unknown> }).__兼教练号码缓存?.clear();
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
  const 纪 = 对纪元();
  const 现 = 缓存().get(人.钥);
  if (现 && 现.纪 === 纪 && 现.到 > Date.now()) return 现.值;
  if (现 && 现.纪 === 纪) {
    void 认一次(db, 人.钥, 人.id, 纪).catch(() => {});
    return 现.值;
  }
  return 认一次(db, 人.钥, 人.id, 纪);
}

function 认一次(db: PrismaClient, 钥: string, id: string | null, 纪: number): Promise<限定 | null> {
  const 在跑 = 刷新中().get(钥);
  if (在跑) return 在跑;
  const 表 = 刷新中();
  // 只读通道开着就在那上面算（见文件头）；关着照旧用钩子给的 db
  const p = 算(读通道不限定(db) ?? db, id)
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

async function 算(db: PrismaClient, id: string | null): Promise<限定 | null> {
  if (!id) return 只看公海;
  const 规则开着 = await 开着(db, 规则.按组织看客户.key);

  const [users, members, depts, 设的市场部门, 设的市场人, 副手, 只看, 标记] = await Promise.all([
    db.user.findMany({ select: { id: true, role: true, active: true } }),
    db.entMember.findMany(),
    db.entDept.findMany({ select: { id: true, name: true, parentId: true, sort: true } }),
    db.setting.findUnique({ where: { key: 市场部门key }, select: { value: true } }),
    db.setting.findUnique({ where: { key: 市场成员key }, select: { value: true } }),
    db.setting.findUnique({ where: { key: 回收站副手键 }, select: { value: true } }),
    db.setting.findUnique({ where: { key: 只看某人键 }, select: { value: true } }),
    db.setting.findUnique({ where: { key: 系统管理员标记键 }, select: { value: true } }),
  ]);
  const 我 = users.find((u) => u.id === id);
  if (!我 || !我.active) return 只看公海;
  const org = 填组织设置(建组织(users, members, depts), 副手?.value, 只看?.value, 标记?.value ?? null);
  // 管理员（admin）、销售教练（coach）：看全部、写全拒（规则开不开都一样）
  if (只读角色({ id }, org)) {
    const 线 = 按线范围of(org, id);
    const 话 = 只读话of({ id }, org);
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
    const [回避, 组员客户, 并入, 并入项目] = await Promise.all([公海回避of(db, id), 组员客户of(db, [id]), 并入留下客户(db, 人们), 并入留下项目(db, 人们)]);
    const 那些 = await db.customer.findMany({ where: 市场相关客户(人们, 并入), select: { id: true, salesOwnerId: true, channelOwnerId: true, pool: { select: { customerId: true } } } });
    const 别人的 = new Set(那些.filter((c) => !看得到(c, [id])).map((c) => c.id));
    for (const c of 组员客户 ?? []) 别人的.add(c);
    return { 我: [id], 本人: id, 读: 人们, 市场: 人们, ...(并入.length ? { 市场并入: 并入 } : {}), ...(并入项目.length ? { 市场并入项目: 并入项目 } : {}), 组员客户, 互看: false, 别人的, 全拦: true, 话: 只看某人话, ...(回避 ? { 公海回避: 回避 } : {}) };
  }
  // 规则关着：原来一律不限定；11-01 起没设业务角色的照样没权限（只看公海）；
  // 原负责人回避（11-03）规则开不开都算，能看全部的（总管理等）不回避
  if (!规则开着) {
    if (能看全部({ id }, org)) return null;
    const 回避 = await 公海回避of(db, id);
    if (没设业务角色(org, id)) return 回避 ? { ...只看公海, 公海回避: 回避 } : 只看公海;
    return 回避 ? { 我: null, 互看: false, 别人的: new Set(), 公海回避: 回避 } : null;
  }
  const 范围 = 组织范围of(org, 我.role, id);
  if (!范围) return null;
  // 兼教练：停用账号名下的客户也读得到（教练看全部）
  if (教练看全部({ id }, org)) {
    const 全 = new Set([...(范围.读 ?? 范围.写), ...users.map((u) => u.id)]);
    if (全.size > 范围.写.length) 范围.读 = [...全];
  }
  const 回避 = await 公海回避of(db, id);
  const 带回避 = 回避 ? { 公海回避: 回避 } : {};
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
  // 市场管理（11-05 客户定）：本人 + 直属下级建的项目（线索）不管什么状态都看得到，只读；直属下级不论是不是市场成员
  const 带市场全看 = 类别.has("市场管理") ? { 市场全看: [id, ...实线下属(org, id, 1)] } : {};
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
  // 条线总管理补「创建人在本线」（P-看-18，用户 11-24）：详情 能看项目 认负责人或创建人在本线（line-viewer.ts 本线的项目），
  // 列表原来只按负责人（读）带。项目补本线建的；客户补名下有本线建的项目的，只读（自己负责的项目挂着的不降，同市场那条）。
  // 名单 = 本线建的客户条件（过上限退回的那句）减掉按负责人（读）、公海早看得到的那几位（现库几十位；名下有本线建的项目的客户大多负责人就在本线），
  // 两路挑出来的客户同一批（审查 11-24）：都从 本线建的客户条件 出发，名单不再另带「不进回收站」（回收站里的照退回那句算，列表那边扩展另会滤掉）。
  // 名单不过上限，裸 SQL 快路照走（过上限 有市场只读 让快路走 Prisma，客户条件 那句是全集，OR 起来一样）
  const 条线 = 条线范围of(org, id);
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
  // 创建人只读（E-602 / F-058）：自己创建、现由别人负责（不在自己和下属名下）、不在公海的客户。市场成员那条（市场相关客户）已含创建人，不重复；
  // 没设业务角色的在上面已经没权限。名单算好带下来（同组员客户）；过上限是 null，退回按关联写的条件，裸 SQL 快路走回 Prisma
  const 创建只读 = new Set<string>();
  let 带创建: { 创建人客户?: 创建人客户读 } = {};
  if (!市场.includes(id)) {
    const 名单 = await 创建人客户编号(db, id, 范围.读 ?? 写);
    const 自己负责 = 名单.length ? await 名下有负责项目的(db, 名单, 写) : new Set<string>();
    for (const c of 名单) if (!自己负责.has(c)) 创建只读.add(c);
    // 仅 = 只因创建人身份看得到的（去掉同时是组员客户、本线建的）：沟通 / 最近一句按它挡老沟通（customer-follow-feed.ts）
    if (名单.length) 带创建 = { 创建人客户: { 名单: 名单.length > 创建人名单上限 ? null : 名单, 本人: id, 仅: new Set(名单.filter((c) => !自己负责.has(c) && !组员只读.has(c) && !线建只读.has(c))) } };
  }
  if (!范围.读 && !市场.length && !组员只读.size && !线建只读.size && !创建只读.size) return { 我: 写, 本人: id, 互看: false, 别人的: new Set(), ...线索, ...带市场全看, ...带回避, ...带组员, ...带待分配放开, ...带条线 };

  // 只能看的那些客户的编号：新建前、改客户前按这份判（钩子里不能现查）
  const 别人的 = new Set<string>([...组员只读, ...线建只读, ...创建只读]);
  const 读 = 范围.读;
  if (读) {
    const 那些 = await db.customer.findMany({
      // 企业版不认渠道负责人（11-04，同 team-scope 可见客户）
      where: { salesOwnerId: { in: 读 } },
      select: { id: true, salesOwnerId: true, channelOwnerId: true, pool: { select: { customerId: true } } },
    });
    for (const c of 那些) if (!看得到(c, 范围.写)) 别人的.add(c.id);
  }
  const [并入, 并入项目] = 市场.length ? await Promise.all([并入留下客户(db, 市场), 并入留下项目(db, 市场)]) : [[], []];
  if (市场.length) {
    // 市场成员相关的客户（11-04 改：负责的 + 建的且不在公海）：看得到、只能看。原来就能动的不降——自己（含实线下属）负责的、公海的，
    // 以及自己负责的项目挂着的客户（在项目下记沟通）都不算只读；只是进了组的照上面组员那条，只读（V3.5.1）
    const 那些 = await db.customer.findMany({
      where: 市场相关客户(市场, 并入),
      select: {
        id: true, salesOwnerId: true, channelOwnerId: true, pool: { select: { customerId: true } },
        projects: { where: { deletedAt: null }, select: { ownerId: true } },
      },
    });
    for (const c of 那些) {
      if (看得到(c, 写)) continue;
      if (c.projects.some((p) => 写.includes(p.ownerId))) continue;
      别人的.add(c.id);
    }
  }
  // 条线总管理的 读 是本线成员（虚线下属另算），加上本线建的那批：不说「虚线下属」（审查 11-24）
  const 线话 = 条线 ? (市场.length ? 条线或市场只读话 : 虚线下属(org, id).size ? 虚线或条线只读话 : 条线只读话) : null;
  const 原话 = 线话 ?? (读 && 市场.length ? 虚线或市场只读话 : 读 ? 虚线只读话 : 市场.length ? 市场只读话 : 组员只读话);
  // 只因创建人看得到的：只说创建人那句；和别的只读并存才换通用的（别的客户也在 别人的 里，话 对整批说）
  const 只有创建 = 创建只读.size > 0 && !读 && !市场.length && !组员只读.size && !线建只读.size;
  const 话 = 教练看全部({ id }, org) ? 教练同事只读话 : 只有创建 ? 创建人只读话 : 创建只读.size ? 创建人或同事只读话 : 原话;
  return {
    我: 范围.写, 本人: id, 互看: false, 别人的, 全拦: true, 话, ...线索,
    ...(读 ? { 读 } : {}),
    ...(市场.length ? { 市场 } : {}),
    ...(并入.length ? { 市场并入: 并入 } : {}),
    ...(并入项目.length ? { 市场并入项目: 并入项目 } : {}),
    ...带市场全看,
    ...带回避,
    ...带组员,
    ...带待分配放开,
    ...带条线,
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
const 回避名单上限 = 100;

/**
 * 这个人要回避哪些公海客户和项目（11-03 用户定：原负责人退到公海，他就看不到客户和项目）。
 * 判「原负责人」用已有字段，不加 schema：
 *   - 项目：最后一次 pool-release 留痕的 fromOwnerId（退项目、超时回收、离职都写；公海项目 ownerId 已清空）
 *   - 客户：最近一次进公海时的负责人是他（M-公海-03 起进公海负责人清空挂占位账号，按 pool-release 认，owner-log-db 公海客户原负责人是）；
 *     负责人还是他（部署前进公海的老数据，存量脚本没跑到的空档也挡住）；
 *     或者他退的项目挂着的公海客户（占位负责人、别人名下的都靠这条）。只认最近一次，曾经负责过、后来转走的不算
 * 不看 CustomerPool.userId：那是操作的人，可能是上级，超时的是空。
 * 客户在公海，下面的项目都算回避（客户都看不到，项目点进去也打不开）。别人领走客户、项目后自然从名单出来，
 * 他是不是还能看回到原来的范围（负责人、组员、上级）。什么都没有的人回 undefined，查询不多任何条件。
 * db 是底层 defaultClient（不过软删扩展），自己带 deletedAt
 */
async function 公海回避of(db: PrismaClient, id: string): Promise<公海回避 | undefined> {
  const { 原负责人回避, 公海里历史负责人是, 一批id数 } = await import("@/lib/project/pool-owner");
  if (!原负责人回避()) return undefined;
  const { 公海客户原负责人是 } = await import("@/lib/owner-log-db");
  const 放回的 = await 公海里历史负责人是(db, [id]);
  const 放走的 = [...(await 公海客户原负责人是(db, [id])).keys()];
  const 他公海客户 = { salesOwnerId: id, pool: { isNot: null }, deletedAt: null };
  // 先按负责人取他名下的公海客户（走 Customer 负责人索引），再按客户编号取下面的项目（11-18 渠道页提速）。
  // 原来一句 project where customer: 他公海客户 + take：库里没有统计信息时 SQLite 走 Project_deletedAt_idx 把全部项目扫一遍再连客户，
  // 6 万多项目约 120ms，名下一个公海客户都没有也照扫；每个人的范围缓存 10 秒，过期后头一个页面都吃这一下。
  // 结果同原来：有没有这样的客户；这些客户下面没删的项目，最多取 回避名单上限 + 1 条（只用来判过没过上限，过了不用名单）
  const 他的公海客户 = (await db.customer.findMany({ where: 他公海客户, select: { id: true } })).map((c) => c.id);
  const 有客户 = 他的公海客户.length > 0;
  const 挂着的: { id: string }[] = [];
  for (let i = 0; i < 他的公海客户.length && 挂着的.length <= 回避名单上限; i += 一批id数) {
    const 行 = await db.project.findMany({ where: { deletedAt: null, customerId: { in: 他的公海客户.slice(i, i + 一批id数) } }, select: { id: true }, take: 回避名单上限 + 1 - 挂着的.length });
    挂着的.push(...行);
  }
  // 他退的项目挂着的公海客户里，负责人不是他的（负责人是他的 回避客户条件 一句带上了）
  const 客户们 = new Set<string>();
  for (let i = 0; i < 放回的.length; i += 一批id数) {
    const 行 = await db.project.findMany({
      where: { id: { in: 放回的.slice(i, i + 一批id数) }, customer: { salesOwnerId: { not: id }, pool: { isNot: null }, deletedAt: null } },
      select: { customerId: true },
    });
    for (const r of 行) 客户们.add(r.customerId);
  }
  for (const c of 放走的) 客户们.add(c);
  const 项目们 = new Set([...放回的, ...挂着的.map((p) => p.id)]);
  // 客户在公海，下面的项目都算回避：放走的客户名下的项目也进名单。名单超上限就退回按关联写的条件，不用数全
  for (let i = 0; i < 放走的.length && 项目们.size <= 回避名单上限; i += 一批id数) {
    const 行 = await db.project.findMany({ where: { customerId: { in: 放走的.slice(i, i + 一批id数) }, deletedAt: null }, select: { id: true }, take: 回避名单上限 + 1 });
    for (const r of 行) 项目们.add(r.id);
  }
  if (!有客户 && !客户们.size && !项目们.size) return undefined;
  const 客户过 = 客户们.size > 回避名单上限;
  const 项目过 = 项目们.size > 回避名单上限;
  const [客户例外, 项目例外] = await Promise.all([
    客户过 ? 宽挡多出的客户(db, id, 客户们) : undefined,
    项目过 ? 宽挡多出的项目(db, id, new Set(放回的), new Set(放走的)) : undefined,
  ]);
  return {
    本人: id,
    客户: 客户过 ? null : [...客户们],
    项目: 项目过 ? null : [...项目们],
    ...(客户例外?.length ? { 客户例外 } : {}),
    ...(项目例外?.length ? { 项目例外 } : {}),
  };
}

/**
 * 名单过上限时 team-scope 退回按关联写的条件，关联写不出「最后一次」，会多挡他早先退过、后来别人领走又退的（X-76，P-公海-04）。
 * 这里把宽条件挡到的（正着查一遍，只取 id）减掉准名单，多出的就是例外，范围里按 id 放出来。
 * 只在过上限的人身上多一句查询；例外也过上限回 undefined，照旧宽挡（多挡不漏）。
 * 客户：准名单 = 客户们（他退的项目挂着的、最近一次放走的是他）+ 负责人是他的（一句条件带上，这里排掉）
 */
async function 宽挡多出的客户(db: PrismaClient, id: string, 准: ReadonlySet<string>): Promise<string[] | undefined> {
  const 留痕 = { kind: "pool-release", fromOwnerId: id };
  const 宽 = await db.customer.findMany({
    where: { pool: { isNot: null }, deletedAt: null, salesOwnerId: { not: id }, OR: [{ projects: { some: { pooledAt: { not: null }, logs: { some: 留痕 } } } }, { ownerLogs: { some: 留痕 } }] },
    select: { id: true },
  });
  const 出 = 宽.map((c) => c.id).filter((c) => !准.has(c));
  return 出.length > 回避名单上限 ? undefined : 出;
}

/** 项目：准名单 = 他最后放回的 + 负责人是他的公海客户下面的 + 他最近一次放走的公海客户下面的；宽条件挡到、又不在这三样里的是例外 */
async function 宽挡多出的项目(db: PrismaClient, id: string, 放回的: ReadonlySet<string>, 放走的: ReadonlySet<string>): Promise<string[] | undefined> {
  const 留痕 = { kind: "pool-release", fromOwnerId: id };
  const 宽 = await db.project.findMany({
    where: {
      deletedAt: null,
      NOT: { customer: { salesOwnerId: id, pool: { isNot: null } } },
      OR: [{ pooledAt: { not: null }, logs: { some: 留痕 } }, { customer: { pool: { isNot: null }, ownerLogs: { some: 留痕 } } }],
    },
    select: { id: true, customerId: true },
  });
  const 出 = 宽.filter((p) => !放回的.has(p.id) && !放走的.has(p.customerId)).map((p) => p.id);
  return 出.length > 回避名单上限 ? undefined : 出;
}

/**
 * 按「市场成员相关」放开读的是哪几位（10-31）：市场管理 = 本人 + 直属下级里的市场成员（11-05 客户定：只认直属下级；自己也是就带上）；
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
  // 渠运（V3.5.1）：自己创建的客户一直看得到，同市场成员看自己的
  if (org.成员.get(id)?.角色们.includes("channel_ops")) 成员.add(id);
  if (是市场管理) {
    const 下 = 实线下属(org, id, 1);
    return [...成员].filter((x) => x === id || 下.has(x));
  }
  return 成员.has(id) ? [id] : [];
}
