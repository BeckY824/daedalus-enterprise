/**
 * 企业版选项字典（2026-10-26，迁移 057）：线索分配、回收、判无效、转让、验证、客户状态、项目标签这几处下拉的选项，
 * 一张 EntDictItem 表按 kind 分。默认值照对方给的流程表，第一次读某一类时补上（迁移不许 INSERT），固定 id；
 * 只停用不删，用过的照样认。只给选项、不设必填（10-26 会定的「首版不设必填」）。
 *
 * 谁能改同项目模式的两本字典：「后台设置谁能改」的字典一行（挡改设置(me, "字典")）。不是企业版不读不写。
 */
import { cache } from "react"; import type { 只读库 } from "@/lib/pack-db";
import { prisma } from "@/lib/prisma";
import { 查完再写 } from "@/lib/check-then-write";
import { 系统写 } from "@/lib/team-scope";
import { 视图中跳过 } from "@/lib/biz-core/view-as";
import type { EntDictItem, Prisma } from "@/generated/prisma";
import { 有规矩 } from "@/lib/house-rules";
import { 旧占位词 } from "@/lib/empty-value";
import { 挡改设置 } from "@/lib/biz-core/edit-perm";
import { 去撤掉的, 字典种类们, 字典定义, 项目画像项, 选项名上限, 其他项, 其他前缀, 拆其他, 其他没写好, 是已撤回收原因, 已撤回收原因话, 是保留回收原因, 保留回收原因话, 字典项释义, 默认号of, 默认序号of, type 字典种类 } from "@/lib/biz-core/dict-kinds";
import { 分配谁能用key, 规整分配谁能用, 能用分配方式, 谁能用的话, type 分配谁能用配置 } from "@/lib/biz-core/assign-use";
import { 读组织 } from "@/lib/biz-core/org";
import { 没设业务角色, 没业务角色不能新建话 } from "@/lib/biz-core/permissions";
import { 规则开着 } from "@/lib/biz-core/rules";
import { 规则名话 } from "@/lib/biz-core/rules-table"; import { 每人限额能用 } from "@/lib/biz-core/paid-assign";
import { 方式对类型, 补的方式 } from "@/lib/follow-method";
import { 默认已签收, 默认运输中 } from "@/lib/project-core/proj-fields";
import { 是状态类 } from "@/lib/biz-core/status-dict";
import { 状态类改项, 加项挡 } from "@/lib/biz-core/status-dict-write";
import { 按名认的项话, 是锁死字典, 锁死加项话, 锁死停用话 } from "@/lib/biz-core/dict-lock";

export * from "@/lib/biz-core/dict-kinds";
export * from "@/lib/biz-core/assign-use";
import { 五种分配方式, 是五值, 分配方式曾用类, 曾用名归哪项 } from "@/lib/biz-core/assign-five";
import { 改分配方式项 } from "@/lib/biz-core/assign-rename";
import { 自动分配没开通话, 自动分配能用 } from "@/lib/biz-core/auto-assign-on";

const 是种类 = (k: unknown): k is 字典种类 => typeof k === "string" && (字典种类们 as readonly string[]).includes(k);
/** 默认项的固定 id：dict-<种类>-<号>，改名不变；号一般就是序号，拿掉过一项的那一类见 默认号 */
const 号id = (kind: 字典种类, n: number) => `dict-${kind}-${n}`;
/** 第 i 个默认项的 id */
const 默认id = (kind: 字典种类, i: number) => 号id(kind, 默认号of(kind, i));

type 结果 = { ok: true } | { ok: false; error: string };

/**
 * 几个人同时第一次读同一类时，别人刚建好的那项会撞唯一键 = 已经有了，跳过（10-30 CI 压测撞出来的）。
 * 注意：吞 P2002 依赖 SQLite 语句级回滚——撞键的那条语句自己回滚、外层事务照常可继续；换成别的库（整个事务作废）这里要改
 */
async function 建了就算(建: PromiseLike<unknown>) {
  try {
    await 建;
  } catch (e) {
    if ((e as { code?: string })?.code !== "P2002") throw e;
  }
}

/** 一类的选项：按排序列出（停用的也列，界面自己挑）；这一类一行都没有就先建默认的 */
export async function 企业字典(kind: 字典种类, db: Prisma.TransactionClient = prisma): Promise<EntDictItem[]> {
  // 切换视图（只读预览）：一笔不写，只读现有的；这一类一行都没有就在内存里给默认项（不落库），页面照常画
  if (await 视图中跳过()) {
    const 有 = 去撤掉的(await db.entDictItem.findMany({ where: { kind }, orderBy: [{ sort: "asc" }, { createdAt: "asc" }] }));
    if (有.length) return 有;
    const 停用 = 字典定义[kind].默认停用 ?? [];
    const 时 = new Date(0);
    return 字典定义[kind].默认.map((name, i) => ({ id: 默认id(kind, i), kind, name, sort: 默认位置(kind, i), active: !停用.includes(name), createdAt: 时 }));
  }
  // 第一次读顺手建默认项是系统写：管理员（admin，只读）打开页面时也得建得上
  return 系统写(() => 企业字典本体(kind, db));
}
async function 企业字典本体(kind: 字典种类, db: Prisma.TransactionClient): Promise<EntDictItem[]> {
  const 停用 = 字典定义[kind].默认停用 ?? [];
  const { 默认顺序 } = 字典定义[kind];
  if (字典定义[kind].旧默认) {
    await 补换默认(kind, db);
    await 删多出的旧默认(kind, db);
  }
  // E-963：客户属性不再并进客户类型（取代 P-抬头-01 的并入），读客户类型不再碰客户属性字典
  if ((await db.entDictItem.count({ where: { kind } })) === 0) {
    for (const [i, name] of 字典定义[kind].默认.entries()) {
      await 建了就算(db.entDictItem.upsert({ where: { kind_name: { kind, name } }, update: {}, create: { id: 默认id(kind, i), kind, name, sort: 默认位置(kind, i), active: !停用.includes(name) } }));
    }
    if (停用.length) await 记下补停过(kind, db);
    if (默认顺序) await 记下(换顺序记号(kind), db);
    await 记下补新过(kind, db);
  } else {
    if (停用.length) await 补停用(kind, 停用, db);
    // 先补新加的默认项（排在原序号上），补换顺序 才看得到它们
    await 补新默认(kind, 停用, db);
    if (默认顺序) await 补换顺序(kind, db);
  }
  return 去撤掉的(await db.entDictItem.findMany({ where: { kind }, orderBy: [{ sort: "asc" }, { createdAt: "asc" }] }));
}

/**
 * 默认停用是后加的（10-28）：之前建好的库里这几项还启用着，补停一次。只停还叫原名的默认项，
 * 停完（或新建时就停着）记一笔，以后管理员自己再启用就不再动它。不放迁移：迁移只加表加列，也管不住「只停一次」
 */
const 补停用记号 = (kind: 字典种类) => `entDict.defaultOff.${kind}`;
async function 记下补停过(kind: 字典种类, db: Prisma.TransactionClient) {
  await db.setting.upsert({ where: { key: 补停用记号(kind) }, update: {}, create: { key: 补停用记号(kind), value: "true" } });
}
async function 补停用(kind: 字典种类, 停用: readonly string[], db: Prisma.TransactionClient) {
  if (await db.setting.findUnique({ where: { key: 补停用记号(kind) } })) return;
  const ids = 字典定义[kind].默认.flatMap((n, i) => (停用.includes(n) ? [默认id(kind, i)] : []));
  await db.entDictItem.updateMany({ where: { kind, id: { in: ids }, name: { in: [...停用] } }, data: { active: false } });
  await 记下补停过(kind, db);
}

/**
 * 默认项改过名（客户状态 10-28 整套换；客户类型 10-30 换两轮：先贸易商→中间贸易商等，再一般客户→暂不确认）：
 * 之前建好的库里，还叫某一轮旧名的默认项（固定 id、名字没被人改过）改成同序号的新名，每轮只改一次，按先后一轮一轮来
 * （很老的库先过第一轮再过第二轮）。新名已经被别的项占了的那一个跳过；人改过名、自己加的不动。每轮改完记一笔，以后不再碰。
 * 旧的第 i 项按号对（号是 i 的那个新默认，见 默认号）；对不上的（需求状态 4 号订单交付）还叫旧名就先停用，删不删看下面 删多出的旧默认。
 * 第一轮的记号沿用原来的 key（已经改过的库不会重来），第二轮起 key 后面带轮次。
 * （T-0304 起客户分配不再单列字典、不再有这一路；客户上的旧值由数据迁移脚本 scripts/ent-t0304-customer-assignway.ts 统一换）
 */
const 换默认记号 = (kind: 字典种类, 轮: number) => (轮 === 0 ? `entDict.defaultRenamed.${kind}` : `entDict.defaultRenamed.${kind}.${轮 + 1}`);
async function 补换默认(kind: 字典种类, db: Prisma.TransactionClient): Promise<void> {
  const { 默认, 旧默认 = [] } = 字典定义[kind];
  const 记号们 = 旧默认.map((_, 轮) => 换默认记号(kind, 轮));
  const 记过 = new Set((await db.setting.findMany({ where: { key: { in: 记号们 } }, select: { key: true } })).map((x) => x.key));
  if (记号们.every((k) => 记过.has(k))) return;
  // 还没记过才开事务：记过之后每次读字典不再为了看记号去占写锁。调用方已经在事务里就沿用那一笔
  const 现有 = await db.entDictItem.findMany({ where: { kind }, select: { id: true, name: true, active: true } });
  const 占着 = new Set(现有.map((x) => x.name));
  for (const [轮, 这轮旧名] of 旧默认.entries()) {
    if (记过.has(记号们[轮])) continue;
    for (const [i, 旧名] of 这轮旧名.entries()) {
      const 新名 = 默认[默认序号of(kind, i)];
      const 按id = 现有.find((x) => x.id === 号id(kind, i));
      const 那项 = 按id?.name === 旧名 ? 按id : undefined;
      if (那项 && !新名) await db.entDictItem.update({ where: { id: 那项.id }, data: { active: false } });
      // 还叫旧名、且启用着，新名也没被别的项占：这次确实改名
      if (那项 && 新名 && 新名 !== 旧名 && !占着.has(新名)) {
        await db.entDictItem.update({ where: { id: 那项.id }, data: { name: 新名 } });
        那项.name = 新名;
        占着.delete(旧名);
        占着.add(新名);
      }
    }
    await 记下(记号们[轮], db);
  }
}

/**
 * 旧默认里对不上新默认号的那几项（需求状态的订单交付，10-31 用户：「清除掉需求状态里的订单交付，这个是没对齐的」）：
 * 固定 id、还叫旧名（停没停用都算）的，没有项目在用就删掉；有项目存着这个值就留着停用（项目上照常显示原值）。
 * 只看项目画像里的单选项（项目画像项），别的种类不删。做完记一笔，以后不再碰
 */
const 删旧默认记号 = (kind: 字典种类) => `entDict.defaultDropped.${kind}`;
const 多出的旧默认 = (kind: 字典种类) => (字典定义[kind].旧默认 ?? []).flatMap((这轮) => 这轮.flatMap((旧名, j) => (默认序号of(kind, j) < 0 ? [[j, 旧名] as const] : [])));
const 单选画像of = (kind: 字典种类) => 项目画像项.find((x) => x.种类 === kind && !x.多选);
/** 这一类有没有「删多出的旧默认」要做（没有的不看记号就返回） */
const 要删旧默认 = (kind: 字典种类) => !!字典定义[kind].旧默认 && 多出的旧默认(kind).length > 0 && !!单选画像of(kind);
async function 删多出的旧默认(kind: 字典种类, db: Prisma.TransactionClient) {
  const 多出的 = 多出的旧默认(kind);
  const 画像 = 单选画像of(kind);
  if (!多出的.length || !画像) return;
  if (await db.setting.findUnique({ where: { key: 删旧默认记号(kind) } })) return;
  for (const [序, 旧名] of 多出的) {
    const 那项 = await db.entDictItem.findFirst({ where: { id: 号id(kind, 序), kind, name: 旧名 }, select: { id: true } });
    if (!那项) continue;
    const 在用 = await db.project.count({ where: { [画像.键]: 旧名 } });
    if (在用) await db.entDictItem.update({ where: { id: 那项.id }, data: { active: false } });
    else await db.entDictItem.deleteMany({ where: { id: 那项.id } });
  }
  await 记下(删旧默认记号(kind), db);
}

/**
 * 默认项后来往末尾加过（10-30：号码类型加传真、Telegram，客户类型加专业运营商、一般客户）：之前建好的库里缺哪个默认 id 就建哪个，
 * 排在序号位置上；原来排在这些位置及以后的（自己加的项）整体往后让，还在新默认后面。名字已经被别的项占了的跳过（不和人加的重名）。
 * 记号存的是补到第几号（最大的默认号 + 1，一般 = 项数），以后默认再往后加还会补；默认停用的建出来就停着。几个人同时补时自己加的会多让几格，相对顺序不变。
 * 只补记号之后新加的号（11-17 复盘第 7 类「读路径写库」核对）：记号以前的默认项已经补过一遍，后来被删掉的（服务器上备份后用脚本删的）
 * 不因为默认又往后加了几项就被一起补回来；没有记号（从没补过）的才按全部默认补
 */
const 补新记号 = (kind: 字典种类) => `entDict.defaultAdded.${kind}`;
// 没有默认项的类（运营策略等）补到第 0 号；Math.max 不带 0 会对空数组得 -Infinity（11-30 c2 上写进了一行 -Infinity）
const 补到 = (kind: 字典种类) => Math.max(0, ...字典定义[kind].默认.map((_, i) => 默认号of(kind, i) + 1));
/** 记号读成数：NaN（含非数字串）当没写过；±Infinity 照常比较（不改「删了不补回」的口径） */
const 记号数 = (v: string | null | undefined): number | undefined => {
  if (v == null) return undefined;
  const n = Number(v);
  return Number.isNaN(n) ? undefined : n;
};
async function 记下补新过(kind: 字典种类, db: Prisma.TransactionClient) {
  const value = String(补到(kind));
  // 默认为空的类（channelStrategy）每次读都走到这里：值没变就不写，别白白顶掉 Setting.updatedAt、让设置缓存失效
  if ((await db.setting.findUnique({ where: { key: 补新记号(kind) }, select: { value: true } }))?.value === value) return;
  await db.setting.upsert({ where: { key: 补新记号(kind) }, update: { value }, create: { key: 补新记号(kind), value } });
}
async function 补新默认(kind: 字典种类, 停用: readonly string[], db: Prisma.TransactionClient) {
  const { 默认 } = 字典定义[kind];
  const 记 = await db.setting.findUnique({ where: { key: 补新记号(kind) } });
  const 已补到 = 记号数(记?.value);
  if (已补到 !== undefined && 已补到 >= 补到(kind)) return;
  const 补过到 = 已补到 ?? 0;
  const 现有 = await db.entDictItem.findMany({ where: { kind }, select: { id: true, name: true } });
  const 缺 = 默认.flatMap((name, i) => (默认号of(kind, i) < 补过到 || 现有.some((x) => x.id === 默认id(kind, i)) || 现有.some((x) => x.name === name) ? [] : [{ name, i }]));
  if (缺.length) {
    await db.entDictItem.updateMany({ where: { kind, sort: { gte: 缺[0].i } }, data: { sort: { increment: 缺.length } } });
    for (const { name, i } of 缺) await 建了就算(db.entDictItem.create({ data: { id: 默认id(kind, i), kind, name, sort: i, active: !停用.includes(name) } }));
  }
  await 记下补新过(kind, db);
}

/**
 * E-963（12-07）：客户属性不再并进客户类型。11-17 P-抬头-01 把属性 10 项并进客户类型后又没删属性字段，两处重叠；
 * 现在两个字段并存、客户类型去掉重叠项。原来的并入函数（并入客户属性，记号 entDict.mergedFrom.custAttr.custType）已删：
 * 已有的库里记号留着没副作用（没人再读它）；这 10 项在正式库由脚本停用（不删行、不动客户值），
 * 默认里拿掉后 补新默认 只认现在的默认（补到的号 = 5），不会把停用 / 删掉的补回来、启用回来。
 */

/** 第 i 个默认项排第几：有 默认顺序 按它，没有就是 i */
function 默认位置(kind: 字典种类, i: number): number {
  const { 默认, 默认顺序 } = 字典定义[kind];
  const k = 默认顺序?.indexOf(默认[i]) ?? -1;
  return k >= 0 ? k : i;
}
const 记下 = (key: string, db: Prisma.TransactionClient) => db.setting.upsert({ where: { key }, update: {}, create: { key, value: "true" } });

/**
 * 默认顺序是后改的（客户状态 10-29：流失挪到丢单前面）：之前建好的库里，要挪的默认项都还是原名、还在原位置（sort = 序号）才挪，
 * 有一项被人改过名或挪过就整类不动（不猜人的意思）。只看一次，记一笔
 */
const 换顺序记号 = (kind: 字典种类) => `entDict.defaultOrder.${kind}`;
async function 补换顺序(kind: 字典种类, db: Prisma.TransactionClient) {
  if (await db.setting.findUnique({ where: { key: 换顺序记号(kind) } })) return;
  const { 默认 } = 字典定义[kind];
  const 要挪 = 默认.flatMap((name, i) => (默认位置(kind, i) !== i ? [{ id: 默认id(kind, i), name, i }] : []));
  const 现有 = await db.entDictItem.findMany({ where: { id: { in: 要挪.map((x) => x.id) } }, select: { id: true, name: true, sort: true } });
  const 没动过 = 要挪.every((x) => 现有.some((r) => r.id === x.id && r.name === x.name && r.sort === x.i));
  if (没动过) for (const x of 要挪) await db.entDictItem.update({ where: { id: x.id }, data: { sort: 默认位置(kind, x.i) } });
  await 记下(换顺序记号(kind), db);
}

/** 全部几类一次读出，设置页用；不是企业版 = null */
export async function 全部企业字典() {
  if (!有规矩("设置")) return null;
  const 各类 = await Promise.all(字典种类们.map(async (k) => [k, await 企业字典(k)] as const));
  return Object.fromEntries(各类) as Record<字典种类, EntDictItem[]>;
}

/** 下拉里能选的名字（停用的不出）；不是企业版 = 空 */
export async function 可选项(kind: 字典种类): Promise<string[]> {
  if (!有规矩("设置")) return [];
  return (await 企业字典(kind)).filter(能选).map((x) => x.name).filter((n) => !(kind === "recycle" && (是已撤回收原因(n) || 是保留回收原因(n))));
}

/** 下拉里能选的：启用着、且不是以前当「没填」用的占位词（暂不确认 / 暂未确认 / 待定，11-11：没填就显示「—」，不给选） */
const 能选 = (x: EntDictItem) => x.active && !旧占位词.includes(x.name.trim());

/**
 * 页面渲染用的读法：同一次请求里同一类只读一次（React cache，10-29）。客户页一屏要读好几类、中栏名单也要读客户状态，
 * 每处直接调 企业字典 是每次 3～4 句（数行数、看记号、取列表）。只给服务端组件渲染用：写库、校验提交（选的原因）照旧现读
 */
export function 页面字典(kind: 字典种类): Promise<EntDictItem[]> {
  // 同一张表上先补再取（测试里 cache 直通，每次 本次字典() 是新表，分开取会取空）
  const 表 = 本次字典();
  预读到(表, [kind]);
  return 表.get(kind)!;
}

/** 这一次请求里读过 / 正在读的各类（React cache：一次请求一份；测试里 cache 直通，就是每次一张新表，照样对，只是不省） */
const 本次字典 = cache(() => new Map<字典种类, Promise<EntDictItem[]>>());

/**
 * 页面一次要好几类时先说一声（11-12 客户详情速度：客户页 + 项目区一屏要 24 类，每类单读是 数行数 + 看记号 + 取列表 3～4 句，合计 70 多句）：
 * 没读过的几类合成两句——这几类的修补记号一句、选项一句；修补都做过（和 企业字典本体 走一遍什么也不写的情形一一对上）的直接用，
 * 没做过的（新库第一次读、默认改过还没补）那一类照旧走 企业字典 一遍。只给渲染用，同 页面字典
 */
export function 预读页面字典(kinds: readonly 字典种类[]): void {
  预读到(本次字典(), kinds);
}
function 预读到(表: Map<字典种类, Promise<EntDictItem[]>>, kinds: readonly 字典种类[]): void {
  const 缺 = [...new Set(kinds)].filter((k) => !表.has(k));
  if (!缺.length) return;
  const 读 = 批量读字典(缺);
  for (const k of 缺) {
    const 这类 = 读.then((r) => r.get(k)!);
    // 没人取的那几类读失败了别成一个没人接的 rejection；取的人照样拿到错
    这类.catch(() => undefined);
    表.set(k, 这类);
  }
}

/** 企业字典本体 里会看的修补记号（各类不一样，见上面各个 补… / 删… / 记下…） */
function 修补记号们(kind: 字典种类): string[] {
  const d = 字典定义[kind];
  return [
    ...(d.旧默认 ?? []).map((_, 轮) => 换默认记号(kind, 轮)),
    ...(要删旧默认(kind) ? [删旧默认记号(kind)] : []),
    ...((d.默认停用 ?? []).length ? [补停用记号(kind)] : []),
    补新记号(kind),
    ...(d.默认顺序 ? [换顺序记号(kind)] : []),
  ];
}
/** 修补都做过了：企业字典本体 这时只会读不会写，返回的就是这一类按 sort、createdAt 排的全部行 */
function 修补都做过(kind: 字典种类, 记: ReadonlyMap<string, string>, 有行: boolean): boolean {
  // 默认一项都没有的类（运营策略、丢单原因）：没行就是没配，记号在就直接用，别每页现读现补
  if (!有行 && 字典定义[kind].默认.length) return false;
  const 补新 = 记号数(记.get(补新记号(kind)));
  if (补新 === undefined || !(补新 >= 补到(kind))) return false;
  return 修补记号们(kind).every((k) => 记.has(k));
}
async function 批量读字典(kinds: readonly 字典种类[]): Promise<Map<字典种类, EntDictItem[]>> {
  // 修补记号走设置缓存（lib/settings.ts，按库指纹作废），不再每页单查一句（11-16 F1）。
  // 记号只加不删、补新的数只涨：缓存旧了顶多是少看到记号 → 那一类走 企业字典 现读现补，结果一样，只是慢一点
  const { 设置原值们 } = await import("@/lib/settings");
  const [记, 行们] = await Promise.all([
    设置原值们(kinds.flatMap(修补记号们)),
    prisma.entDictItem.findMany({ where: { kind: { in: [...kinds] } }, orderBy: [{ sort: "asc" }, { createdAt: "asc" }] }),
  ]);
  const 出 = new Map<字典种类, EntDictItem[]>();
  for (const k of kinds) {
    const 这类 = 去撤掉的(行们.filter((x) => x.kind === k));
    出.set(k, 修补都做过(k, 记, 这类.length > 0) ? 这类 : await 企业字典(k));
  }
  return 出;
}
/** 同 可选项，走 页面字典 */
export const 页面可选项 = cache(async (kind: 字典种类): Promise<string[]> => {
  if (!有规矩("设置")) return [];
  const 名们 = 可选名们(await 页面字典(kind));
  return kind === "recycle" ? 名们.filter((n) => !是已撤回收原因(n) && !是保留回收原因(n)) : 名们;
});
/** 一类字典行里下拉能选的名字（同 页面可选项 的筛法）：已经拿到行的（如物流状态还要认已签收）用它，不用再读一遍 */
export function 可选名们(行们: readonly EntDictItem[]): string[] {
  return 行们.filter(能选).map((x) => x.name);
}

/**
 * 下拉里每项下面那行灰字（10-30，客户状态、客户类型）：名字 → 释义，只列有释义的（停用的也列：客户身上的原值可能是停用项）。
 * 按默认 id 认（字典项释义），所以管理员改了名的还带着原释义，自己加的没有。界面只拿得到名字，所以按名字给
 */
export const 页面释义 = cache(async (kind: 字典种类): Promise<Record<string, string>> => {
  if (!有规矩("设置") || !字典定义[kind].释义) return {};
  const 表: Record<string, string> = {};
  for (const x of await 页面字典(kind)) {
    const 释 = 字典项释义(kind, x.id);
    if (释) 表[x.name] = 释;
  }
  return 表;
});
/** 客户页、客户列表用的两类释义一次给（字典已经被 页面可选项 读过，走请求内缓存，不多查库） */
export const 页面客户释义 = cache(async (): Promise<{ 状态: Record<string, string>; 类型: Record<string, string> }> => {
  const [状态, 类型] = await Promise.all([页面释义("custStatus"), 页面释义("custType")]);
  return { 状态, 类型 };
});

/**
 * 下拉提交上来的原因（10-27）：不是企业版或没选 = null；选的必须是这一类当前启用的选项。
 * 在事务外调（读设置别进事务，会等到超时）。
 */
export async function 选的原因(kind: 字典种类, v: unknown): Promise<{ ok: true; 值: string | null } | { ok: false; error: string }> {
  if (!有规矩("设置")) return { ok: true, 值: null };
  const n = typeof v === "string" ? v.trim() : "";
  if (!n) return { ok: true, 值: null };
  if (kind === "recycle" && 是已撤回收原因(n)) return { ok: false, error: 已撤回收原因话 };
  if (kind === "recycle" && 是保留回收原因(n)) return { ok: false, error: 保留回收原因话 };
  // 选「其他」要写一句：存成「其他：xxx」，只要「其他」这一项还启用着
  const 其他错 = 其他没写好(n);
  if (其他错) return { ok: false, error: 其他错 };
  const { 选, 写 } = 拆其他(n);
  if (!(await 可选项(kind)).includes(选 ?? n)) return { ok: false, error: `「${选 ?? n}」不在${字典定义[kind].名}里（可能刚被停用），刷新后再选` };
  return { ok: true, 值: 选 === 其他项 ? `${其他前缀}${写.trim()}` : n };
}

/**
 * 客户列表「更多筛选 · 分配方式」的候选名：字典 assign 现有的全部项（含停用的：老客户上还存着）。只读、不建默认项；
 * 页面和服务端同用，默认五个名由 customers/extra-filters.ts 补在后面
 */
export async function 分配方式字典全部名(db: Pick<Prisma.TransactionClient, "entDictItem"> = prisma): Promise<string[]> {
  const 行 = await db.entDictItem.findMany({ where: { kind: "assign" }, orderBy: [{ sort: "asc" }, { createdAt: "asc" }], select: { name: true } });
  return 行.map((x) => x.name);
}

/** 分配方式默认五项的序号：0 指定分配、1 自动分配、2 公海捞取、3 暂不分配、4 个人自持（默认id("assign", i)） */
export type 分配方式序号 = 0 | 1 | 2 | 3 | 4;
export const 是分配方式序号 = (x: unknown): x is 分配方式序号 => x === 0 || x === 1 || x === 2 || x === 3 || x === 4;

/** 分配记录上的「分配方式」：取字典里这一项现在的叫法（改过名跟着改）；事务外调，事务里传 tx */
export async function 分配方式叫法(i: 分配方式序号, db: Prisma.TransactionClient = prisma): Promise<string> {
  const 有 = (await 企业字典("assign", db)).find((x) => x.id === 默认id("assign", i));
  return 有?.name ?? 字典定义.assign.默认[i];
}

/**
 * 客户分配（Customer.assignWay）T-0304 起和项目的「分配方式」用同一份字典 assign（五值：指定分配 / 自动分配 / 公海捞取 / 暂不分配 / 个人自持，同序同叫法）。
 * 不另起一类的理由：设置里改一处两处跟着；只借「选项」，不借项目上「谁能用」（assign-use.ts，限制销售能选哪几种）——那是项目分配动作的限制，
 * 客户档案的下拉和保存校验只认「字典里启用中的」，所以客户页不会因谁能用而少选项。
 * 系统自动写的映射：自持 → 个人自持；非自持 → 指定分配；公海领取 / 出公海归您 → 公海捞取。
 */
export const 客户分配序号 = { 指定分配: 0, 公海捞取: 2, 个人自持: 4 } as const;
export type 客户分配序号 = (typeof 客户分配序号)[keyof typeof 客户分配序号];

/**
 * 系统自动写客户「客户分配」时用的叫法：按 assign 默认项 id 取字典里这一项现在的叫法（改过名跟着改）；
 * 这一类还没建过 = 默认叫法；被停用了 = null（不写）。只读、不建默认项，事务里也能调（传 tx）
 */
export async function 客户分配叫法(i: 客户分配序号, db: Pick<Prisma.TransactionClient, "entDictItem"> = prisma): Promise<string | null> {
  const 有 = await db.entDictItem.findUnique({ where: { id: 默认id("assign", i) }, select: { name: true, active: true } });
  if (!有) return 字典定义.assign.默认[i];
  return 有.active ? 有.name : null;
}

/** 五值（固定 id dict-assign-0..4）现在的叫法：可选 = 启用着的（人工选得到），全部 = 含停用的，再加改名时记下的曾用名（改名不回写旧数据，存着曾用名的照认）；字典里自己加的第六项不算（T-0710）。没建过的行按默认叫法。调用方先判企业版 */
export async function 分配方式五值名(db: Pick<Prisma.TransactionClient, "entDictItem"> = prisma): Promise<{ 可选: string[]; 全部: string[] }> {
  // 不在这里判企业版（企业版() 调用数有基线）：调用方都已在企业版分支里（保存企业资料、行内改、企业导入、页面 `企 ?`）
  // assign 一类最多几行，整类读出来在内存里按固定 id 取（不用 in 数组）
  return 五值名从行(await db.entDictItem.findMany({ where: { OR: [{ kind: "assign" }, { kind: 分配方式曾用类 }] }, select: { id: true, name: true, active: true } }));
}
/** 同上，已经拿到字典行的（页面渲染走 页面字典）直接用 */
export function 五值名从行(行们: readonly { id: string; name: string; active: boolean }[]): { 可选: string[]; 全部: string[] } {
  const 可选: string[] = [];
  const 全部: string[] = [];
  for (const [i, 默认名] of 五种分配方式.entries()) {
    const 有 = 行们.find((x) => x.id === 默认id("assign", i));
    const 名 = 有?.name ?? 默认名;
    全部.push(名);
    if (!有 || 有.active) 可选.push(名);
  }
  for (const x of 行们) if (曾用名归哪项(x.id) !== null && !行们.some((y) => y.name === x.name && 曾用名归哪项(y.id) === null)) 全部.push(x.name);
  return { 可选, 全部 };
}
/** 页面用：分配方式下拉只列五值（走请求内缓存） */
export const 页面分配方式五值 = cache(async (): Promise<string[]> => 五值名从行(await 页面字典("assign")).可选);

/** 客户分配这一格的值是不是五值之一（停用的也算；撤销时还回原值前核一下，原值是浏览器带回来的）。旧三值、字典里自己加的第六项不认（T-0710，c2 旧值 0 条） */
export async function 是客户分配项(v: string, db: Pick<Prisma.TransactionClient, "entDictItem"> = prisma): Promise<boolean> {
  if (是五值(v)) return true;
  return (await 分配方式五值名(db)).全部.includes(v);
}

/** 物流状态默认项里「已签收」那一项的 id（dict-projLogistics-2）：改名不变 */
const 已签收id = 默认id("projLogistics", 字典定义.projLogistics.默认.indexOf(默认已签收));
export type 已签收认法结果 = { 名们: string[]; 现名: string; 停用: boolean };

/**
 * 物流状态里算「已签收」的名字（客户 11-19 定稿：物流要选到已签收才算填了）。纯函数，行们 = 字典 projLogistics 的行（含停用的）。
 *   - 按默认项 id 认那一项：管理员把它改了名（比如改成「已送达」），新名照认；
 *     项目上存的是选项名、改名不回写，改名前已经选了「已签收」的项目也照认（默认名一起算）
 *   - 改名之后又新加了一项叫「已签收」：那是另一项，默认名不再认（只认 id 那一项现在的名字）
 *   - 这一类还没建过、或那一项不在了（字典只停用不删，按理不会）：只认默认名
 *   - 停用了也照认（已经选上的不作废）；停用后下拉里选不到，项目页、完成节点框提示管理员去设置里启用
 */
export function 已签收认法(行们: readonly { id: string; name: string; active: boolean }[]): 已签收认法结果 {
  return 默认项认法(行们, 已签收id, 默认已签收);
}

/** 按默认项 id 认字典里的某一项（已签收 / 运输中共用）：规矩见 已签收认法 */
function 默认项认法(行们: readonly { id: string; name: string; active: boolean }[], id: string, 默认名: string): 已签收认法结果 {
  const 那项 = 行们.find((x) => x.id === id);
  if (!那项) return { 名们: [默认名], 现名: 默认名, 停用: false };
  const 默认名被占 = 行们.some((x) => x.id !== 那项.id && x.name === 默认名);
  return { 名们: [...new Set([那项.name, ...(默认名被占 ? [] : [默认名])])], 现名: 那项.name, 停用: !那项.active };
}

/** 读库版：只读、不建默认项，事务里也能调（传 tx） */
export async function 已签收物流状态(db: 只读库<"entDictItem"> = prisma): Promise<已签收认法结果> {
  return 已签收认法(await db.entDictItem.findMany({ where: { kind: "projLogistics" }, select: { id: true, name: true, active: true } }));
}

/** 物流状态默认项里「运输中」那一项的 id（dict-projLogistics-1）：改名不变 */
const 运输中id = 默认id("projLogistics", 字典定义.projLogistics.默认.indexOf(默认运输中));

/**
 * 物流状态里算「运输中」的名字（客户原话：「当物流状态变为运输中时必填」物流单号）。纯函数，同 已签收认法：
 * 按默认项 id 认（管理员改了名新名照认，改名前存的「运输中」也认）；改名后又新加一项叫「运输中」的那是另一项、不认；停用了照认
 */
export function 运输中认法(行们: readonly { id: string; name: string; active: boolean }[]): 已签收认法结果 {
  return 默认项认法(行们, 运输中id, 默认运输中);
}

/** 读库版：只读、不建默认项，事务里也能调（传 tx） */
export async function 运输中物流状态(db: 只读库<"entDictItem"> = prisma): Promise<已签收认法结果> {
  return 运输中认法(await db.entDictItem.findMany({ where: { kind: "projLogistics" }, select: { id: true, name: true, active: true } }));
}

/** 分配方式谁能用（assign-use.ts）：没存 = 默认；不是企业版 = 空 */
export async function 读分配谁能用(): Promise<分配谁能用配置> {
  if (!有规矩("设置")) return {};
  const { getSetting } = await import("@/lib/settings");
  return 规整分配谁能用(await getSetting<unknown>(分配谁能用key));
}

/**
 * 用某个分配方式之前查：这个人的业务角色能不能用（i 是默认项序号）。
 * null = 能用，否则是挡住的那句；不是企业版 = null（不管）。事务外调
 */
/** 「线索分配」开关关着：自动分配没人能分，新建页不给（X-79 → P-转-03）；已在待分配的由系统管理员在项目上改负责人 */
const 线索分配没开话 = () => `规则「${规则名话("线索分配", !每人限额能用())}」没开，不能自动分配：换一种分配方式`;
const 自动分配关着 = async (i: 分配方式序号) => i === 1 && !(await 规则开着("线索分配"));

/** 不看付费：只问「这次是不是市场分配」的地方传（指定分配的限人、定方向照旧，和自动分配买没买无关，T-0577） */
export async function 挡分配方式(me: { id: string; role: string }, i: 分配方式序号, 不看付费?: true): Promise<string | null> {
  if (!有规矩("设置")) return null;
  const id = 默认id("assign", i);
  const [org, 配置] = await Promise.all([读组织(), 读分配谁能用()]);
  if (能用分配方式(org, me, id, 配置)) return (await 自动分配关着(i)) ? 线索分配没开话() : i === 1 && !不看付费 && !自动分配能用() ? 自动分配没开通话 : null;
  // 没设角色的哪种都用不了，直说没设角色，别报「只有……能用」让人以为换一种就行（D3-6）
  if (没设业务角色(org, me.id)) return 没业务角色不能新建话;
  return 谁能用的话(id, await 分配方式叫法(i), 配置);
}

/** 建档向导的「分配方式」下拉：默认五项里这个人能用、还启用着的，按字典顺序；不是企业版 = 空 */
export async function 我能用的分配方式(me: { id: string; role: string }): Promise<{ i: 分配方式序号; 名: string }[]> {
  if (!有规矩("设置")) return [];
  const [项们, org, 配置, 分配开着] = await Promise.all([企业字典("assign"), 读组织(), 读分配谁能用(), 规则开着("线索分配")]);
  const 出: { i: 分配方式序号; 名: string }[] = [];
  for (const x of 项们) {
    const i = [0, 1, 2, 3, 4].find((k) => 默认id("assign", k) === x.id);
    if (!是分配方式序号(i) || !x.active) continue;
    if (i === 1 && (!分配开着 || !自动分配能用())) continue; // 「线索分配」开关关着不给自动分配（X-79 → P-转-03）；没开通（付费，T-0577）也不给
    if (能用分配方式(org, me, x.id, 配置)) 出.push({ i, 名: x.name });
  }
  return 出;
}

/** 存「谁能用」：只认分配方式字典里有的项；谁能改同字典一行 */
export async function 改分配谁能用(me: { id: string; role: string }, 配置: unknown): Promise<结果> {
  const 挡住 = await 挡(me, "assign");
  if (挡住) return { ok: false, error: 挡住 };
  const 有的 = new Set((await 企业字典("assign")).map((x) => x.id));
  const 新 = Object.fromEntries(Object.entries(规整分配谁能用(配置)).filter(([id]) => 有的.has(id)));
  const { setSetting } = await import("@/lib/settings");
  await setSetting(分配谁能用key, { ...(await 读分配谁能用()), ...新 });
  return { ok: true };
}

async function 挡(me: { id: string; role: string }, kind: unknown): Promise<string | null> {
  if (!有规矩("设置")) return "企业版才有这项设置";
  if (!是种类(kind)) return "没有这类选项";
  const 挡住 = await 挡改设置(me, "字典");
  return 挡住 && `${字典定义[kind].名}${挡住}`;
}

function 规整名(name: unknown): string | { error: string } {
  const n = typeof name === "string" ? name.trim() : "";
  if (!n) return { error: "选项不能空着" };
  if (n.length > 选项名上限) return { error: `选项请控制在 ${选项名上限} 字以内` };
  return n;
}

/** 加一个选项，排在这一类最后；停用过的同名选项重新启用 */
export async function 加字典项(me: { id: string; role: string }, kind: unknown, name: unknown): Promise<结果 & { id?: string }> {
  const 挡住 = await 挡(me, kind);
  if (挡住) return { ok: false, error: 挡住 };
  const k = kind as 字典种类;
  if (是锁死字典(k)) return { ok: false, error: 锁死加项话(字典定义[k].名) }; // T-0725：分配方式固定五项，不许新增（含「同名重新启用」那条路）
  const n = 规整名(name);
  if (typeof n !== "string") return { ok: false, ...n };
  if (k === "recycle" && 是保留回收原因(n)) return { ok: false, error: 保留回收原因话 };
  if (是状态类(k)) { const 撞 = 加项挡(k, n); if (撞 && !(await prisma.entDictItem.findUnique({ where: { kind_name: { kind: k, name: n } } }))) return { ok: false, error: 撞 }; }
  await 企业字典(k);
  // 查同名、查最大排序、写：一笔事务里做完；同时加同名的，后到的撞唯一键，回「已经有了」不抛
  try {
    return await 查完再写(async (tx) => {
      const 有 = await tx.entDictItem.findUnique({ where: { kind_name: { kind: k, name: n } } });
      if (有) {
        if (有.active) return { ok: false as const, error: `已经有「${n}」了` };
        await tx.entDictItem.update({ where: { id: 有.id }, data: { active: true } });
        return { ok: true as const, id: 有.id };
      }
      const 末 = await tx.entDictItem.aggregate({ where: { kind: k }, _max: { sort: true } });
      const r = await tx.entDictItem.create({ data: { kind: k, name: n, sort: (末._max.sort ?? -1) + 1 } });
      return { ok: true as const, id: r.id };
    });
  } catch (e) {
    const t = (e as { meta?: { target?: unknown } } | null)?.meta?.target;
    const 撞名 = Array.isArray(t) ? t.some((x) => String(x).includes("name")) : typeof t === "string" ? t.includes("name") : true;
    if ((e as { code?: string })?.code === "P2002" && 撞名) return { ok: false, error: `已经有「${n}」了` };
    throw e;
  }
}

/** 改名 / 停用 / 启用。不删：停用的不能再选，已经用过的照样显示 */
export async function 改字典项(me: { id: string; role: string }, id: string, patch: { name?: unknown; active?: boolean }): Promise<结果 & { kind?: 字典种类; 原名?: string }> {
  const r = await prisma.entDictItem.findUnique({ where: { id: String(id ?? "") } });
  const 挡住 = await 挡(me, r?.kind ?? 字典种类们[0]);
  if (挡住) return { ok: false, error: 挡住 };
  if (!r) return { ok: false, error: "这个选项已经不在了，刷新看看" };
  if (是锁死字典(r.kind) && patch.active === false) return { ok: false, error: 锁死停用话(字典定义[r.kind as 字典种类].名) }; // T-0725：分配方式不许停用（改名、启用照常）
  const data: { name?: string; active?: boolean } = {};
  if (patch.name !== undefined) {
    const n = 规整名(patch.name);
    if (typeof n !== "string") return { ok: false, ...n };
    if (r.kind === "recycle" && 是保留回收原因(n)) return { ok: false, error: 保留回收原因话 }; const 认名 = n !== r.name ? 按名认的项话(r.kind, r.name) : null; if (认名) return { ok: false, error: 认名 };
    if (n !== r.name && (await prisma.entDictItem.findUnique({ where: { kind_name: { kind: r.kind, name: n } } }))) {
      return { ok: false, error: `已经有「${n}」了` };
    }
    data.name = n;
  }
  if (patch.active !== undefined) data.active = patch.active === true;
  if (data.active && r.kind === "recycle" && 是保留回收原因(r.name)) return { ok: false, error: 保留回收原因话 };
  if (是状态类(r.kind)) return 状态类改项(r.kind, r, data); // 合同状态、备货状态：系统用不能停用、改名连带（status-dict-write.ts）
  if (r.kind === "assign") { const 改了 = await 改分配方式项(r.id, data); if (!改了.ok) return 改了; } // T-0710：改名记曾用名，曾用名不给别的项
  else await prisma.entDictItem.update({ where: { id: r.id }, data });
  return { ok: true, kind: r.kind as 字典种类, 原名: r.name };
}

/**
 * 跟进记录的沟通方式和类型一起定（10-31，企业版）；事务外调。
 * 选了方式：得是启用着的（改已有的、方式没变的不查：原来那项后来停用了照样能存），type 按方式对出来。
 * 没选方式：任务、提醒没有方式；别的按 type 补一个（从旧入口、AI 速记来的）。不是企业版：method 不写
 */
export async function 定沟通方式(method: unknown, type: string, 原方式?: string | null): Promise<{ ok: true; method?: string | null; type: string } | { ok: false; error: string }> {
  if (!有规矩("设置")) return { ok: true, type };
  if (type === "TASK" || type === "REMIND") return { ok: true, method: null, type };
  const n = typeof method === "string" ? method.trim() : "";
  if (!n) {
    // 改已有的、没带方式（旧入口）：type 没变就留着原来的方式，不把 Telegram 冲成「其他方式」
    if (原方式 && 方式对类型(原方式) === type) return { ok: true, method: 原方式, type };
    // 「其他」类没选方式：留空（11-17，显示「—」），不自动填成「其他方式」；别的类型按类型补
    return { ok: true, method: 补的方式(type), type };
  }
  if (n !== 原方式) {
    const 查 = await 选的原因("followMethod", n);
    if (!查.ok) return 查;
  }
  return { ok: true, method: n, type: 方式对类型(n) };
}

/** 发起主体没选时补的这一项（11-01 客户答复 #2：默认「我方发起」） */
export const 默认发起主体 = "我方发起";

/**
 * 跟进记录的发起主体（11-01，企业版，字典 followInitiator）；事务外调。
 * 不是企业版：undefined = 不写这一列。任务、提醒：null。
 * 没选：改已有的不动（undefined，旧入口不带这一格）；新记的补「我方发起」。
 * 选了：得是启用着的；改已有的、和原来一样的不查（原来那项后来停用了照样能存）
 */
export async function 定发起主体(v: unknown, type: string, 原: { 有: boolean; 值?: string | null } = { 有: false }): Promise<{ ok: true; initiator?: string | null } | { ok: false; error: string }> {
  if (!有规矩("设置")) return { ok: true };
  if (type === "TASK" || type === "REMIND") return { ok: true, initiator: null };
  const n = typeof v === "string" ? v.trim() : "";
  if (!n) return 原.有 ? { ok: true } : { ok: true, initiator: 默认发起主体 };
  if (原.有 && n === 原.值) return { ok: true, initiator: n };
  if (!(await 可选项("followInitiator")).includes(n)) return { ok: false, error: `「${n}」不在${字典定义.followInitiator.名}里（可能刚被停用），刷新后再选` };
  return { ok: true, initiator: n };
}

/**
 * 新记一条沟通（项目上记、建档向导、线索转项目、客户页建项目）的方式和类型、发起主体一起定好再去规整；事务外调。
 * 别的版本原样回去（发起主体清掉，这一列只企业版写）
 */
export async function 认跟进方式<T extends { type: string; method?: string | null; initiator?: string | null }>(f: T): Promise<T | { error: string }> {
  if (!f || typeof f !== "object") return f;
  if (!有规矩("设置")) return f.initiator == null ? f : { ...f, initiator: null };
  const r = await 定沟通方式(f.method, f.type);
  if (!r.ok) return { error: r.error };
  const 发起 = await 定发起主体(f.initiator, r.type);
  if (!发起.ok) return { error: 发起.error };
  return { ...f, type: r.type, method: r.method ?? null, initiator: 发起.initiator ?? null };
}
