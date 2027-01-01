/**
 * 飞书提醒带按钮（T-0468）：跟进计划到期 / 逾期的飞书提醒，给计划负责人本人发成卡片，每条带「完成」「顺延」。
 * 这里只管开不开、拼卡、按库里现状重画；点击在 feishu-notice-click.ts，回调入口 /api/feishu/notice-card。
 *
 * - 开关 enterprise.cap.feishu-notice-card（默认关）+ 名单 Setting 名单键（登录账号数组；写 "*" = 全员；没设 / 空 = 谁都不发卡）
 * - 回调的两项凭据（环境变量）没配齐也不发卡：发出去点了没反应
 * - 回调 value 只放 { act, n: 通知行 id, ns: 本卡各行通知 id }，不放客户 / 计划 id；计划 id 一律从通知行的去重键里解
 * - 行上的字只用通知行当时存下的标题正文，不去读客户现名；已经不归他、现在看不到的连这句也不写
 * - 重画时每条按库里现状写，叫法同网页（现状文）：
 *     没动过（日子还是提醒那天、没办完）→ 原标题正文；过了那天的「今天到期」写成「已逾期」
 *     跟进计划：完成 →（已完成）；改期 →（已改到 哪天）；删了 →（这条计划已经不在了）
 *     项目下一步：有结局 →（项目已结束：结局叫法），异常状态 →（项目已标成异常）；改期 →（已改到 哪天）；清空 →（下一步已清掉）
 * - 重画时每一行（带不带按钮）先过同一个 归类们，再由 出字 一处写：
 *     归他本人 → 写客户名和主题，不写负责人（转过手的，存下的负责人就不对了）
 *     归他下属 → 只写条数（下属有 N 条待处理 / 下属的都处理完了）；带按钮的那一行另写「这条现在不归你」
 *     其余 → 只算进「其余 N 条到系统里看」
 * - 同一条里的见面提醒（prebrief-push.ts）：还归他、看得到客户、没改期没取消的照写几点见谁，其余只算条数
 * - 客户给了别人、计划仍是本人的：网页也不让改期，只给「完成」
 */
import { 查通知, 查一条通知 } from "@/lib/pack-write/notice";
import { 读项目, 读人员, 读客户 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { getSetting } from "@/lib/settings";
import { 新功能开着, 能力表 } from "@/lib/capability";
import { calendarDay } from "@/lib/schedule-date";
import { 分段查 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import { 通知文字打码 } from "@/lib/biz-core/notice-mask"; import { 按收件人打通知 } from "@/lib/biz-core/name-mask";
import { 通知显示, 通知种类显示 } from "@/lib/enterprise/notice-display";
import { 权限组织 } from "@/lib/biz-core/org";
import { 负责人和上级 } from "@/lib/project-core/org-core";
import { 客户事项挡of } from "@/lib/enterprise/follow-perm";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 字典of, 结局叫法, type 阶段字典 } from "@/lib/project-core/stage-dict";
import { 有放弃参数, 去放弃参数 } from "@/lib/enterprise/lead-giveup-core";
import { 纯, 说明, 文本, 头, 壳, 卡片字节上限, type 卡片 } from "@/packs/feishu/lib/feishu-card";
import { 列项 } from "@/lib/enterprise/digest-round";
import { 看得到的客户 } from "@/lib/biz-core/visible-customers";

const prisma = 包库("飞书");

/** 名单：登录账号数组，"*" = 全员 */
export const 提醒按钮名单键 = "enterprise.feishu-notice-card.accounts";
/** 合进汇总的行 feishuError 以这句开头（feishu-push.ts 推汇总 写），重画时靠它和 feishuAt 认出同一条消息里的其他行 */
export const 汇总记号 = "合并进 1 条汇总";
export const 卡上几条 = 5;
const 别的列几条 = 10;

export type 按钮动作 = "done" | "undo" | "next" | "mon";
export const 按钮动作们: readonly 按钮动作[] = ["done", "undo", "next", "mon"];

const 取 = (v: string | undefined) => v?.trim() || null;
/** 通知应用（甲）回调的加密密钥和校验码，只从环境变量读；缺一项 = null */
export function 回调密钥(): { encryptKey: string; verificationToken: string } | null {
  const encryptKey = 取(process.env.ENT_FEISHU_APP_ENCRYPT_KEY);
  const verificationToken = 取(process.env.ENT_FEISHU_APP_VERIFICATION_TOKEN);
  return encryptKey && verificationToken ? { encryptKey, verificationToken } : null;
}

export async function 提醒按钮对他开着(登录账号: string): Promise<boolean> {
  if (!新功能开着(能力表.飞书提醒按钮)) return false;
  const 名单 = await getSetting<unknown>(提醒按钮名单键);
  const 我 = 登录账号.trim().toLowerCase();
  return Array.isArray(名单) && 名单.some((x) => typeof x === "string" && (x.trim() === "*" || (我 !== "" && x.trim().toLowerCase() === 我)));
}

/** 到期 / 逾期类的去重键（跟进计划、项目下一步）；别的种类 null */
function 解到期键(键: string): { 型: "plan" | "next"; id: string; 日: string } | null {
  const m = /^(?:dueitem:)?(?:due|overdue):(plan|next):([^:]+):(\d{4}-\d{2}-\d{2})$/.exec(键);
  return m ? { 型: m[1] as "plan" | "next", id: m[2], 日: m[3] } : null;
}
/** 去重键 → 计划 id 和提醒时的计划日；不是跟进计划的（项目下一步、别的种类）null */
export function 解计划键(键: string): { 计划id: string; 日: string } | null {
  const k = 解到期键(键);
  return k?.型 === "plan" ? { 计划id: k.id, 日: k.日 } : null;
}

const 计划列 = {
  id: true, ownerId: true, done: true, subject: true, method: true, customerId: true, plannedAt: true, plannedOn: true, plannedHasTime: true, updatedAt: true,
  customer: { select: { salesOwnerId: true, deletedAt: true, pool: { select: { customerId: true } } } },
} as const;
/** 按 id 读计划（看全部：转走的也要读得到，才说得出「不归你」）；归不归他由调用方判 */
export const 读计划们 = (ids: readonly string[]) =>
  看全部(() => 分段查([...new Set(ids)], (段) => 读客户("飞书").followPlan.findMany({ where: { id: { in: 段 } }, select: 计划列 })));
export type 计划行 = Awaited<ReturnType<typeof 读计划们>>[number];

export const 不在了话 = "这条计划已经不在了";
export const 不归你话 = "这条现在不归你";
const 计划归谁 = (p: 计划行) => (p.customer.pool || p.customer.deletedAt ? null : p.ownerId);
export const 归他 = (p: 计划行, userId: string) => 计划归谁(p) === userId;
export const 计划日 = (p: 计划行) => p.plannedOn ?? calendarDay(p.plannedAt);

type 态 = { 种: "可办" } | { 种: "已完成" } | { 种: "说"; 话: string; 藏?: true };
/** 归他本人的计划此刻怎样；undefined = 删了 */
function 本人态(p: 计划行 | undefined, 日: string): 态 {
  if (!p) return { 种: "说", 话: 不在了话, 藏: true };
  if (计划日(p) !== 日) return { 种: "说", 话: p.done ? "这条已经完成了" : `已改到 ${计划日(p)}` };
  return { 种: p.done ? "已完成" : "可办" };
}

type 通知行 = { id: string; kind: string; title: string; body: string; dedupeKey: string; link?: string | null };
type 我 = { id: string; role: string };
type 卡行 = { id: string; 文: string; 态: 态; 日: string; 能改期: boolean };
const 通知列 = { id: true, kind: true, title: true, body: true, dedupeKey: true, link: true } as const;
const 成文 = (r: 通知行) => {
  const 显 = 通知显示(r);
  return 通知文字打码([显.title, 显.body].filter((x) => x.trim()).join("\n")).slice(0, 300);
};
/** 还没办、日子没变的：原标题正文；提醒那天已经过了，「今天到期」改成「已逾期」 */
const 行文 = (r: 通知行) => {
  const k = 解到期键(r.dedupeKey);
  return 成文(k && k.日 < calendarDay(new Date()) ? { ...r, title: r.title.replace(/^(跟进计划|项目下一步)今天到期/, "$1已逾期") } : r);
};
/** 已经办了 / 改了的：标题去掉「今天到期 / 已逾期」、后面写现状，旧到期日不写（项目那句下一步也是旧的，整句不写） */
const 现状文 = (r: 通知行, 话?: string) => {
  const title = r.title.replace(/^(跟进计划|项目下一步)(今天到期|已逾期)/, "$1").slice(0, 200) + (话 ? `（${话}）` : "");
  const body = 解到期键(r.dedupeKey)?.型 === "next" ? "" : r.body.split(" · ").filter((x) => !x.startsWith("到期日 ")).join(" · ");
  return 成文({ ...r, title, body });
};
const 计划现状话 = (p: 计划行, 日: string) => (p.done ? "已完成" : 计划日(p) !== 日 ? `已改到 ${计划日(p)}` : null);
function 项目现状话(p: { result: string | null; nextStepAt: Date | null }, 日: string, 字典: 阶段字典 | undefined): string | null {
  if (p.result === "异常状态") return "项目已标成异常";
  if (p.result) return `项目已结束：${结局叫法(p.result, 字典)}`;
  if (!p.nextStepAt) return "下一步已清掉";
  const 现日 = calendarDay(p.nextStepAt);
  return 现日 === 日 ? null : `已改到 ${现日}`;
}

/** 这些本人计划里网页让不让改期：同 savePlan 的 客户事项挡（客户已给了别人的只能勾完成）；项目负责人用到才查，一次查齐 */
async function 能改期的(谁: 我, 计划们: readonly 计划行[]): Promise<Set<string>> {
  const 出 = new Set<string>();
  if (!计划们.length) return 出;
  const org = await 权限组织();
  let 取: Promise<{ customerId: string; ownerId: string }[]> | null = null;
  const 项目们 = () => (取 ??= 看全部(() => 分段查([...new Set(计划们.map((p) => p.customerId))], (段) => 读项目("飞书").project.findMany({ where: { customerId: { in: 段 }, ...项目不在公海 }, select: { customerId: true, ownerId: true } }))));
  for (const p of 计划们) {
    const 挡 = await 客户事项挡of(谁, { salesOwnerId: p.customer.salesOwnerId, 在公海: !!p.customer.pool }, org, async () => (await 项目们()).filter((x) => x.customerId === p.customerId).map((x) => x.ownerId));
    if (!挡) 出.add(p.id);
  }
  return 出;
}

/** 逾期提醒正文末尾是提醒那时的负责人（due-notice.ts 补上级）；今天到期的只发本人，不带 */
const 负责人尾 = /^([\s\S]*到期日 [^·]*) · 负责人：([\s\S]*)$/;
const 是逾期 = (键: string) => /^(?:dueitem:)?overdue:/.test(键);
const 去负责人 = (r: 通知行): 通知行 => (是逾期(r.dedupeKey) ? { ...r, body: r.body.replace(负责人尾, "$1") } : r);

type 项目行 = { id: string; ownerId: string; result: string | null; nextStepAt: Date | null };
/** 计 / 项 都没有的「本人」= 计划真的删了 */
type 归类行 = { r: 通知行; 日: string; 带钮: boolean; 归: "本人" | "下属" | "其余"; 办了: boolean; 计?: 计划行; 项?: 项目行 };
/**
 * 重画时唯一的归类：按此刻的库，这一行现在归本人 / 归他下属 / 其余，以及办没办。
 *   - 归谁看计划、项目现在的负责人；「下属」和当初发给谁同一条规则（负责人和上级）。进了公海、客户删了、项目看不到 = 其余
 *   - 办了 = 办完、有结局、下一步清掉、日子改到今天以后、计划删了
 *   - 没带按钮、提醒时是下属的、现在转给了他本人：其余（不让他从旧提醒里看到转手前的客户）；带按钮的要写明办的是哪条，归本人
 * 「提醒时是下属的」通知行没直接存，用已有字段认：下属也收到了同一去重键的提醒，或正文写的负责人是他现在某个下属的名字（和他本人同名的不算）。
 * 下属改过名又没收到同一条的认不出，只按现在归谁写；要认准得给通知行加列。
 */
async function 归类们(谁: 我 & { name: string }, 行们: readonly 通知行[], 带钮: (r: 通知行) => boolean): Promise<归类行[]> {
  const 解 = 行们.flatMap((r) => { const k = 解到期键(r.dedupeKey); return k ? [{ r, k }] : []; });
  if (!解.length) return [];
  const ids = (型: "plan" | "next") => [...new Set(解.filter((x) => x.k.型 === 型).map((x) => x.k.id))];
  const [计划们, 项目们, org] = await Promise.all([
    读计划们(ids("plan")),
    分段查(ids("next"), (段) => 读项目("飞书").project.findMany({ where: { id: { in: 段 }, ...项目不在公海, customer: { pool: null, deletedAt: null } }, select: { id: true, ownerId: true, result: true, nextStepAt: true } })),
    权限组织(),
  ]);
  const 计划of = new Map(计划们.map((p) => [p.id, p])), 项目of = new Map(项目们.map((p) => [p.id, p]));
  const 下属们 = new Set(org ? [...org.成员.keys(), ...(org.停用的 ?? [])].filter((id) => id !== 谁.id && 负责人和上级(org, id).includes(谁.id)) : []);
  const 逾期键 = 下属们.size ? [...new Set(解.filter((x) => 是逾期(x.r.dedupeKey)).map((x) => x.r.dedupeKey))] : [];
  const [同收, 下属人] = 逾期键.length
    ? await Promise.all([
        分段查(逾期键, (键段) => 分段查([...下属们], (段) => 查通知("飞书", prisma, { where: { userId: { in: 段 }, dedupeKey: { in: 键段 } }, select: { dedupeKey: true } }))),
        分段查([...下属们], (段) => 读人员("飞书").user.findMany({ where: { id: { in: 段 } }, select: { name: true } })),
      ])
    : [[], []];
  const 下属收过 = new Set(同收.map((x) => x.dedupeKey)), 下属名 = new Set(下属人.map((u) => 通知文字打码(u.name)));
  下属名.delete(通知文字打码(谁.name));
  const 原是下属的 = (r: 通知行) => 是逾期(r.dedupeKey) && (下属收过.has(r.dedupeKey) || 下属名.has(负责人尾.exec(r.body)?.[2] ?? ""));
  const 今 = calendarDay(new Date());
  return 解.map(({ r, k }): 归类行 => {
    const 底 = { r, 日: k.日, 带钮: 带钮(r) }, 让 = !底.带钮 && 原是下属的(r);
    if (k.型 === "plan") {
      const 计 = 计划of.get(k.id);
      if (!计) return { ...底, 归: 让 ? "下属" : "本人", 办了: true };
      return { ...底, 计, 归: 归哪(计划归谁(计), 让), 办了: 计.done || 计划日(计) > 今 };
    }
    const 项 = 项目of.get(k.id);
    return { ...底, 项, 归: 归哪(项?.ownerId ?? null, 让), 办了: !!项 && (!!项.result || !项.nextStepAt || calendarDay(项.nextStepAt) > 今) };
  });
  function 归哪(主: string | null, 让: boolean): 归类行["归"] {
    if (主 === 谁.id) return 让 ? "其余" : "本人";
    return 主 && 下属们.has(主) ? "下属" : "其余";
  }
}

/** 列 = 没带按钮的本人条目，每条要写的字；余 = 只算进「其余 N 条」的；下属话 = 下属那一句，没有就是 null；没事了 = 不用留「去处理」 */
type 出的字 = { 行们: 卡行[]; 列: string[]; 余: number; 下属话: string | null; 没事了: boolean };
/** 归好类的行统一在这里变成字 */
async function 出字(谁: 我, 类们: readonly 归类行[]): Promise<出的字> {
  const 能改 = await 能改期的(谁, 类们.flatMap((x) => (x.带钮 && x.归 === "本人" && x.计 && !x.计.done ? [x.计] : [])));
  // 后台能改结局叫法（同项目页），有结局的才读
  const 字典 = 类们.some((x) => x.归 === "本人" && x.项?.result) ? 字典of(true, (await 生效组织规则()).阶段.出口叫法) : undefined;
  const 行们: 卡行[] = [], 列: string[] = [];
  let 余 = 0, 待处理 = 0, 处理了 = 0;
  for (const { r: 原, 日, 带钮, 归, 办了, 计, 项 } of 类们) {
    const r = 去负责人(原);
    if (归 === "其余") { 余++; continue; }
    if (归 === "下属") {
      if (办了) 处理了++;
      else 待处理++;
      if (带钮) 行们.push({ id: r.id, 文: "", 日, 态: { 种: "说", 话: 不归你话, 藏: true }, 能改期: false });
    } else if (带钮) {
      const 态 = 本人态(计, 日);
      行们.push({ id: r.id, 文: 态.种 === "可办" ? 行文(r) : 现状文(r), 日, 态, 能改期: !!计 && 能改.has(计.id) });
    } else if (!计 && !项) 列.push(`跟进计划（${不在了话}）`);
    else {
      const 话 = 计 ? 计划现状话(计, 日) : 项目现状话(项!, 日, 字典);
      列.push(话 ? 现状文(r, 话) : 行文(r));
    }
  }
  // 还有进了其余的就不说「都处理完了」：那几条可能原是下属的，不一定办了
  const 下属清了 = !待处理 && !余 && 处理了 > 0;
  return {
    行们, 列, 余,
    下属话: 待处理 ? `下属有 ${待处理} 条待处理` : 下属清了 ? "下属的都处理完了" : null,
    没事了: 下属清了 && !列.length && 行们.every((x) => x.态.种 !== "可办"),
  };
}

const 钮 = (字: string, value: { act: 按钮动作; n: string; ns: string[] }, type = "default") =>
  ({ tag: "column", width: "auto", elements: [{ tag: "button", type, text: 纯(字), behaviors: [{ type: "callback", value }] }] });
const 开链 = (字: string, url: string, type: string) => ({ tag: "button", type, text: 纯(字), behaviors: [{ type: "open_url", default_url: url }] });

function 画(x: { 标题: string; 头文: string[]; 行们: readonly 卡行[]; ns: string[]; 余: number; 链接: string | null }): 卡片 {
  const ns = x.ns;
  const 元素: object[] = x.头文.filter((t) => t.trim()).map(文本);
  for (const r of x.行们) {
    if (元素.length) 元素.push({ tag: "hr" });
    if (r.态.种 !== "说" || !r.态.藏) 元素.push(文本(r.文));
    if (r.态.种 === "说") { 元素.push(说明(r.态.话)); continue; }
    if (r.态.种 === "已完成") 元素.push(说明("已完成"));
    const 钮们 = r.态.种 === "已完成"
      ? [钮("撤销完成", { act: "undo", n: r.id, ns })]
      : [钮("完成", { act: "done", n: r.id, ns }, "primary"), ...(r.能改期 ? [钮("顺延到下一工作日", { act: "next", n: r.id, ns }), 钮("顺延到下周一（放假则往后顺）", { act: "mon", n: r.id, ns })] : [])];
    元素.push({ tag: "column_set", flex_mode: "flow", columns: 钮们 });
  }
  if (x.余 > 0) 元素.push(说明(`其余 ${x.余} 条到系统里看`));
  if (x.链接) {
    元素.push({ tag: "hr" });
    const 放弃 = 有放弃参数(x.链接);
    元素.push(开链("去处理", 放弃 ? 去放弃参数(x.链接) : x.链接, "default"));
    if (放弃) 元素.push(开链("豁免", x.链接, "default"));
  }
  return 壳(头("blue", x.标题), 元素);
}

/**
 * 发之前（轮到这一条时）拼卡。回 null = 照旧发文字：开关关、不在名单、回调凭据没配齐、里面没有本人还没完成的跟进计划、卡太大、读库出错。
 * 汇总 = true 时原汇总文整段放在最前面，别的种类、下属的不会丢；单条就是那一行自己。
 */
export async function 发前拼卡(userId: string, ids: readonly string[], m: { 标题: string; 正文: string; 链接: string | null }, 汇总: boolean): Promise<卡片 | null> {
  try {
    if (!新功能开着(能力表.飞书提醒按钮) || !回调密钥()) return null;
    const 人 = await 读人员("飞书").user.findUnique({ where: { id: userId }, select: { id: true, role: true, email: true } });
    if (!人 || !(await 提醒按钮对他开着(人.email))) return null;
    const 行们 = await 按收件人打通知(userId, await 分段查([...ids], (段) => 查通知("飞书", prisma, { where: { id: { in: 段 }, userId }, select: 通知列 })));
    const 解 = 行们.flatMap((r) => { const k = 解计划键(r.dedupeKey); return k ? [{ r, k }] : []; });
    const 计划 = new Map((await 读计划们(解.map((x) => x.k.计划id))).filter((p) => 归他(p, 人.id)).map((p) => [p.id, p]));
    const 能改 = await 能改期的(人, [...计划.values()].filter((p) => !p.done));
    const 能办 = 解.flatMap(({ r, k }): 卡行[] => {
      const p = 计划.get(k.计划id), 态 = 本人态(p, k.日);
      return p && 态.种 === "可办" ? [{ id: r.id, 文: 行文(r), 日: k.日, 态, 能改期: 能改.has(p.id) }] : [];
    }).sort((a, b) => (a.日 < b.日 ? -1 : a.日 > b.日 ? 1 : a.id < b.id ? -1 : 1));
    if (!能办.length) return null;
    const 卡 = 画({ 标题: 汇总 ? m.标题 : "跟进提醒", 头文: 汇总 ? [m.正文] : [], 行们: 能办.slice(0, 卡上几条), ns: 能办.slice(0, 卡上几条).map((r) => r.id), 余: Math.max(0, 能办.length - 卡上几条), 链接: m.链接 });
    return Buffer.byteLength(JSON.stringify(卡)) <= 卡片字节上限 ? 卡 : null;
  } catch (e) {
    console.warn("[飞书推送] 带按钮的提醒没拼成，照旧发文字：", e instanceof Error ? e.name : "未知错误");
    return null;
  }
}

/**
 * 见面提醒此刻还能写出几点见谁的那几行（要在收件人身份里调）：计划还归他、他看得到客户、没办没删、时间没改。
 * 字取通知行存下的标题，「1 小时后（11:00）」这类过了时的话换成钟点。回 通知行 id → 字
 */
async function 见面行文(userId: string, 行们: readonly 通知行[]): Promise<Map<string, string>> {
  const 解 = 行们.flatMap((r) => { const m = /^prebrief:([^:]+):(\d+)$/.exec(r.dedupeKey); return m ? [{ r, id: m[1], 时: Number(m[2]) }] : []; });
  if (!解.length) return new Map();
  const 计划 = new Map((await 读计划们(解.map((x) => x.id))).filter((p) => 归他(p, userId) && !p.done).map((p) => [p.id, p]));
  const 看得到 = await 看得到的客户([...计划.values()].map((p) => p.customerId));
  return new Map(解.flatMap(({ r, id, 时 }): [string, string][] => {
    const p = 计划.get(id);
    return p && p.plannedAt.getTime() === 时 && 看得到.has(p.customerId) ? [[r.id, 通知文字打码(r.title.replace(/^[^（]*（(\d{2}:\d{2})）/, "$1 "))]] : [];
  }));
}

/** 重画时「同一条提醒里的其他通知」：本人的到期 / 逾期类列 列几条 条（标题加正文），下属的另起一句只写条数，别的种类同原混类汇总，只按种类写条数（见面提醒能写的带上几点见谁）。回没列出来的到期类有几条 */
function 其他通知文(别的: readonly 通知行[], 现: 出的字, 见面: ReadonlyMap<string, string>, 列几条: number): { 头文: string[]; 余: number } {
  const 列 = 现.列.slice(0, 列几条).map((文, i) => `${i + 1}. ${文}`);
  const 按种 = new Map<string, number>();
  for (const r of 别的) if (!解到期键(r.dedupeKey)) 按种.set(r.kind, (按种.get(r.kind) ?? 0) + 1);
  const 见 = 别的.flatMap((r) => { const 名 = 见面.get(r.id); return 名 ? [{ kind: r.kind, rowId: r.id, 名 }] : []; });
  const 数 = [...按种].map(([kind, n]) => {
    const 条们 = 见.filter((x) => x.kind === kind);
    const 剩 = n - 条们.length;
    return `${通知种类显示(kind)} ${n} 条${条们.length ? `：${[...列项(条们), ...(剩 ? [`另 ${剩} 条到系统里看`] : [])].join("；")}` : ""}`;
  });
  const 总 = 现.列.length + 现.余 + [...按种.values()].reduce((a, n) => a + n, 0);
  const 头文 = 列.length + 数.length ? [[`同一条提醒里的其他 ${总} 条：`, ...列, ...数].join("\n")] : [];
  return { 头文: 现.下属话 ? [...头文, 现.下属话] : 头文, 余: 现.列.length + 现.余 - 列.length };
}

/**
 * 点完按库里现状重画整张卡，要在 以谁的身份(谁.id) 里调（处理通知卡点击 是唯一调用处）。ns 只认本人的跟进计划通知行；
 * 这条是汇总发的，就把同一条消息里的其他通知（同一人、同一刻、同一汇总记号）列回来，此刻不能给他看的只算进「其余 N 条」。
 * 下属的都处理完了、卡上也没有别的要办的，不留「去处理」。
 * 超过卡片字节上限就少列几条。完整链接由调用方给（feishu-push.ts 的 完整链接，这里不反向引它）。
 */
export async function 重画通知卡(谁: 我 & { name: string }, n: string, ns: readonly string[], 完整链接: (l: string | null) => string | null): Promise<卡片> {
  const userId = 谁.id;
  const 本 = await 查一条通知("飞书", prisma, { where: { id: n, userId }, select: { ...通知列, feishuAt: true, feishuError: true } });
  const 合的 = !!本?.feishuAt && !!本.feishuError?.startsWith(汇总记号);
  const 批 = 合的 ? await 查通知("飞书", prisma, { where: { userId, feishuAt: 本!.feishuAt, feishuError: 本!.feishuError }, select: 通知列, orderBy: [{ createdAt: "asc" }, { id: "asc" }] }) : null;
  const 序 = [...new Set([...ns.slice(0, 卡上几条), n])].slice(0, 卡上几条 + 1);
  const 原源 = 批 ?? (await 分段查(序, (段) => 查通知("飞书", prisma, { where: { userId, id: { in: 段 } }, select: 通知列 })));
  const 源 = await 按收件人打通知(userId, 原源);
  const 钮行 = 源.filter((r) => 序.includes(r.id) && 解计划键(r.dedupeKey)).sort((a, b) => 序.indexOf(a.id) - 序.indexOf(b.id));
  const 在卡 = new Set(钮行.map((r) => r.id));
  const 别的 = (批 ? 源 : []).filter((r) => !在卡.has(r.id));
  const 现 = await 出字(谁, await 归类们(谁, [...钮行, ...别的], (r) => 在卡.has(r.id)));
  const 没事了 = 现.没事了 && 别的.every((r) => 解到期键(r.dedupeKey));
  const 见面 = await 见面行文(userId, 别的);
  const 拼 = (列几条: number) => 画({
    标题: 合的 ? `跟进提醒（共 ${批!.length} 条）` : "跟进提醒",
    ...其他通知文(别的, 现, 见面, 列几条), 行们: 现.行们,
    ns: 钮行.map((r) => r.id), // 这次进了其余的也带着：转回来时按钮还在
    链接: 没事了 ? null : 完整链接(合的 ? "/follow-ups/plans" : (本?.link ?? "/follow-ups/plans")),
  });
  let 列几条 = Math.min(别的列几条, 现.列.length), 卡 = 拼(列几条);
  while (列几条 > 0 && Buffer.byteLength(JSON.stringify(卡)) > 卡片字节上限) 卡 = 拼(--列几条);
  return 卡;
}
