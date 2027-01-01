/**
 * 飞书消息卡片（JSON 2.0，T-0389 C）：只拼 JSON，不碰库、不发消息（发 / 更新走 feishu-push，失败退回文字回执）。
 * 三种：
 *   1 已写入：客户名 + AI 要点 + 表单（聊天文字 / 每张图 / 每个视频 / 每个文件各一个勾选，默认全勾）+「按勾选更新」+「撤销这条跟进」，有待办卡再给「记下这条待办」；
 *   2 没认出 / 重名：候选最多 5 位按钮（只传序号）+「到系统里搜客户」链接；
 *   3 写入前确认：「认出是 xx，要写入吗」+ 勾选 +「写入」+「不是这位」。
 * 回调 value 只带 act / 序号，不带任何客户、跟进、附件 id（回调里的 id 不可信，落地时一律从库里的入站行取）。
 * 写入钮例外多带两样：清单版本 v（出卡时刻）和项目标识 p，只用来和库里卡片态比对「点的是不是现在这张卡」，对不上就不写；写哪个项目永远取库里卡片态，不取回调。
 * 未验证（没连真飞书）：checker / form 的字段名和表单回调结构按公开资料写，见交回。
 */
import { 过期行话, 过期没列话 } from "@/packs/feishu/lib/feishu-todo-past";
import { 改期两头 } from "@/lib/agent/plan-resched-ends";
import { 原有话, type 原有记 } from "@/packs/feishu/lib/feishu-late-resched-words";
import { 钟点注 } from "@/lib/agent/plan-clock-note";
import { 原文未挂话, 直写没开话 } from "@/packs/feishu/lib/feishu-receipt-text";
import type { 项目判 } from "@/packs/feishu/lib/feishu-project-pick";
import type { 选联系人 } from "@/packs/feishu/lib/feishu-contact-pick";
import { 记为进程钮 } from "@/lib/project-core/process-note-words";
export type 勾选项 = { 键: string; 文: string; 勾: boolean };
export type 卡片 = Record<string, unknown>;

export const 候选上限 = 5;
/** 飞书卡片官方上限 30 KB；留余量按 28 KB 守 */
export const 卡片字节上限 = 28 * 1024;
/** 勾选项最多列这么多个附件，其余合成一行「其余 N 个附件一起保存」 */
export const 勾选附件上限 = 30;
export const 其余键 = "rest";
const 没存列出上限 = 5;
const 要点上限 = 600;
const 项文上限 = 40;

const 截 = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}…` : s);
/** 北京时间（UTC+8，不依赖机器时区）的 月-日 / 时:分 */
const 北京 = (毫: number): { 日: string; 时分: string } => {
  const d = new Date(毫 + 8 * 3600_000);
  const 二 = (n: number) => String(n).padStart(2, "0");
  return { 日: `${二(d.getUTCMonth() + 1)}-${二(d.getUTCDate())}`, 时分: `${二(d.getUTCHours())}:${二(d.getUTCMinutes())}` };
};
/**
 * 项目按钮字：项目名太长只截项目名、阶段保留；同名同阶段的写建项日期（北京时间「12-03 建」，同一天建的再加时分）区分；
 * 旧卡片态没存建项时间的退回项目编号（id 末 4 位）
 */
export function 项目钮字(p: { id: string; 名: string; 辅: string; 建?: number }, 全部: { id: string; 名: string; 辅: string; 建?: number }[], 上限 = 40): string {
  const 同 = 全部.filter((x) => x.id !== p.id && x.名 === p.名 && x.辅 === p.辅);
  const 重 = 同.length > 0;
  let 区分 = "";
  if (重) {
    if (typeof p.建 === "number" && Number.isFinite(p.建)) {
      const 我 = 北京(p.建);
      const 同日 = 同.some((x) => typeof x.建 === "number" && Number.isFinite(x.建) && 北京(x.建).日 === 我.日);
      区分 = ` ${我.日}${同日 ? ` ${我.时分}` : ""} 建`;
    } else 区分 = ` #${p.id.slice(-4)}`;
  }
  const 尾 = `${p.辅 ? `（${p.辅}）` : ""}${区分}`;
  const 留 = Math.max(4, 上限 - [...尾].length);
  const 名 = [...p.名].length > 留 ? `${[...p.名].slice(0, 留 - 1).join("")}…` : p.名;
  return `${名}${尾}`;
}
export const 纯 = (content: string) => ({ tag: "plain_text", content });
/** 说明小字：内容含不可信文字（客户名、文件名）的也走 plain_text，不会被当 markdown / @ 解析 */
export const 说明 = (content: string) => ({ tag: "div", text: { tag: "plain_text", text_size: "notation", content } });
/** 不可信内容（客户名、AI 要点、文件名、识出的字）一律 plain_text，不进 markdown：<at id=all> / 链接 / 加粗都不会生效 */
export const 文本 = (content: string) => ({ tag: "div", text: { tag: "plain_text", content } });
const 回调 = (value: Record<string, unknown>) => [{ type: "callback", value }];

/** 勾选项的键：text / img-序号 / video-序号 / file-序号（序号 = 暂存清单里的序号） */
export const 键of = (类: "图片" | "视频" | "文件", 序号: number) => `${类 === "图片" ? "img" : 类 === "视频" ? "video" : "file"}-${序号}`;
export function 读键(键: string): { 类: "文字" | "图片" | "视频" | "文件"; 序号: number } | null {
  if (键 === "text") return { 类: "文字", 序号: -1 };
  const m = /^(img|video|file)-(\d{1,4})$/.exec(键);
  return m ? { 类: m[1] === "img" ? "图片" : m[1] === "video" ? "视频" : "文件", 序号: Number(m[2]) } : null;
}

export function 勾选项们(x: {
  文字条数: number;
  附件们: { 类: "图片" | "视频" | "文件"; 序号: number; 名: string; 识出?: string | null }[];
  勾?: ReadonlySet<string>;
  /** 第一次画卡时定下的「其余」附件键（之后删了前面的也不往前顶）；不传 = 按顺序前 30 个之外的 */
  其余键们?: ReadonlySet<string>;
}): 勾选项[] {
  const 勾 = (k: string) => (x.勾 ? x.勾.has(k) : true);
  const 出: 勾选项[] = [];
  if (x.文字条数 > 0) 出.push({ 键: "text", 文: `聊天文字 ${x.文字条数} 条`, 勾: 勾("text") });
  let 张 = 0;
  const 其余们 = x.其余键们;
  const 列 = 其余们 ? x.附件们.filter((a) => !其余们.has(键of(a.类, a.序号))) : x.附件们.slice(0, 勾选附件上限);
  const 其余数 = x.附件们.length - 列.length;
  for (const a of 列) {
    const k = 键of(a.类, a.序号);
    if (a.类 === "图片") {
      张++;
      const 字 = (a.识出 ?? "").replace(/\s+/g, " ").trim();
      出.push({ 键: k, 文: 字 ? `图片 ${张}：${截(字, 14)}（原图存附件）` : `图片 ${张}（没识出字，原图存附件）`, 勾: 勾(k) });
    } else 出.push({ 键: k, 文: `${a.类}《${截(a.名, 项文上限)}》`, 勾: 勾(k) });
  }
  if (其余数 > 0) 出.push({ 键: 其余键, 文: `其余 ${其余数} 个附件一起保存`, 勾: 勾(其余键) });
  return 出;
}

/** 拟好的待办：日期和内容写在卡上、按钮上方，点之前看得到（T-1233） */
export type 待办项 = { subject: string; plannedAt: string; projectId?: string; 改下一步?: { 项目: string; 事: string; 时: string; 另记?: boolean }; 原有?: 原有记; 序?: number; 过期日?: string; 默认钟点?: string };
/** 有钮 = 已写入卡：对上原来一条的，这里给「改成这个日子」「另记一条」（带 原有 的排在 5 条之外也要列，不然没处点） */
function 待办行(项们: 待办项[] | undefined, 有钮 = false): object[] {
  const 没列 = 过期没列话(项们 ?? [], 5, 有钮);
  return [...(项们 ?? []).filter((x, k) => k < 5 || x.原有).flatMap(({ subject, plannedAt: 时, projectId, 改下一步: 标, 原有: 原, 序, 过期日, 默认钟点 }) => {
    const 钟注 = 钟点注({ plannedAt: 时, 默认钟点, 改下一步: 标 }), 注行 = 钟注 ? [文本(钟注)] : [];
    const 过 = !时 && !!过期日, plannedAt = 过 ? 过期日! : 时, 原有 = 过 ? undefined : 原;
    const 两头 = 标?.时 && !标.另记 && (!projectId || projectId === 标.项目) ? 改期两头(标.时, plannedAt) : null;
    const 改期 = 两头 ? `（把${标!.事 ? `「${截(标!.事, 40)}」` : "原来约的"}从 ${两头[0]} 改到 ${两头[1]}）` : "";
    // 只写了日期的照字面；带时刻的换成北京日
    const 毫 = Date.parse(plannedAt);
    const 日 = !Number.isFinite(毫) ? "" : new Date(/^\d{4}-\d{2}-\d{2}$/.test(plannedAt) ? 毫 : 毫 + 8 * 3600_000).toISOString();
    const 行 = 文本(日 ? `待办：${日.slice(5, 10)}（周${"日一二三四五六"[new Date(日.slice(0, 10)).getUTCDay()]}）${截(subject, 60)}${改期}${过 ? 过期行话(有钮) : ""}` : `待办：（没写日期，请到系统里补）${截(subject, 60)}`);
    if (!原有) return [行, ...注行];
    const 钮 = (act: string, 字: string) => ({ tag: "button", type: "default", text: 纯(字), behaviors: 回调({ act, i: 序 }) });
    return [行, ...注行, 文本(原有话(原有, plannedAt)), ...(有钮 ? [...(原有.变了 ? [] : [钮("move", "改成这个日子")]), 钮("todo", "另记一条")] : [])];
  }), ...(没列 ? [文本(没列)] : [])];
}
const 语音行 = (v?: { 段数: number; 总秒: number }) => (v && v.段数 > 0 ? [说明(`有 ${v.段数} 段语音（共 ${v.总秒} 秒）微信没有导出声音，要记的请打字补一句。`)] : []);

function 勾选表单(项们: 勾选项[], 按钮: object[]): object {
  return {
    tag: "form",
    name: "sel",
    elements: [
      ...项们.map((x) => ({ tag: "checker", name: x.键, checked: x.勾, text: 纯(x.文) })),
      ...按钮,
    ],
  };
}

/** 没能存进附件的清单（卡上最多列几个，其余合成「另有 N 个」）；写前确认 / 选客户卡也要让人在点之前就看到，它们不在勾选里 */
function 没存行(全: { 名: string; 原因: string }[] | undefined): object[] {
  if (!全?.length) return [];
  const 列 = 全.slice(0, 没存列出上限);
  return [说明(`没存进附件：${列.map((n) => `《${截(n.名, 项文上限)}》${截(n.原因, 30)}`).join("；")}${全.length > 列.length ? `；另有 ${全.length - 列.length} 个也没存上` : ""}`)];
}

/** 整张卡超长时先截要点（再不行连要点都不放），保证不超飞书上限 */
function 控长(造: (要点上限: number) => 卡片): 卡片 {
  let 卡 = 造(要点上限);
  for (const 限 of [300, 120, 40, 0]) {
    if (Buffer.byteLength(JSON.stringify(卡)) <= 卡片字节上限) break;
    卡 = 造(限);
  }
  return 卡;
}

export const 头 = (template: string, title: string) => ({ template, title: 纯(title) });
export const 壳 = (header: object, elements: object[]): 卡片 => ({ schema: "2.0", config: { update_multi: true }, header, body: { elements } });

export function 卡_已写入(x: { 客户名: string; 记到项目?: string; 未计入话?: string; 已记话?: string; 已填话?: string; 没填?: { 话: string; 链接: string | null }; 要点: string; 项们: 勾选项[]; 语音?: { 段数: number; 总秒: number }; 有待办卡?: boolean; 待办?: 待办项[]; 没存?: { 名: string; 原因: string }[]; /** 挂附件那一步整个抛错：有几个附件没挂上 */ 没挂数?: number; /** 聊天原文.txt 已存附件 */ 原文已存?: boolean; /** 原文提到别的客户，没挂 */ 原文未挂?: boolean; /** 正文是「没总结出来」：给「再总结一次」钮 */ 可再总结?: boolean }): 卡片 {
  return 控长((上限) => 造已写入(x, 上限));
}
function 造已写入(x: Parameters<typeof 卡_已写入>[0], 点上限: number): 卡片 {
  const 没存全 = x.没存 ?? [];
  return 壳(头("green", "已写入跟进"), [
    文本(`客户：${x.客户名}`),
    ...(x.记到项目 ? [文本(`记到项目：${x.记到项目}`)] : []),
    ...(x.未计入话 ? [文本(x.未计入话)] : []),
    ...(x.已记话 ? [文本(x.已记话)] : []),
    ...(x.已填话 ? [文本(x.已填话)] : []),
    ...(x.没填 ? [文本(x.没填.话)] : []),
    ...(x.没填?.链接 ? [{ tag: "button", type: "default", text: 纯("去项目画像里填"), behaviors: [{ type: "open_url", default_url: x.没填.链接 }] }] : []),
    ...(点上限 > 0 ? [文本(`AI 要点：${截(x.要点, 点上限)}`)] : []),
    { tag: "hr" },
    勾选表单(x.项们, [
      { tag: "button", name: "update", type: "primary", form_action_type: "submit", text: 纯("按勾选更新"), behaviors: 回调({ act: "update" }) },
    ]),
    ...没存行(没存全),
    ...(x.没挂数 ? [说明(`${x.没挂数} 个附件可能没挂全，请到系统里该条跟进核对，缺的再补传。`)] : []),
    ...(x.原文已存 ? [说明("聊天原文已存附件。")] : []),
    ...(x.原文未挂 ? [说明(`${原文未挂话}。`)] : []),
    ...(x.可再总结 ? [再总结钮] : []),
    ...语音行(x.语音),
    ...待办行(x.待办, true),
    ...(x.有待办卡 ? [{ tag: "button", type: "default", text: 纯("记下这条待办"), behaviors: 回调({ act: "todo" }) }] : []),
    { tag: "button", type: "danger", text: 纯("撤销这条跟进"), behaviors: 回调({ act: "undo" }) },
    说明("不想留的取消勾选后点「按勾选更新」；全不勾 = 撤销这条跟进。"),
  ]);
}

const 再总结钮 = { tag: "button", type: "default", text: 纯("再总结一次"), behaviors: 回调({ act: "resum" }) };

export const 只记一位话 = "只会记到你点的那一位，另一位请单独再发一条";
export function 卡_选客户(x: { 原因: string; 候选名们: string[]; 搜索链接: string | null; 收到: string; 语音?: { 段数: number; 总秒: number }; 重名?: boolean; 版?: number; AI要点?: string; /** 原文点到两位或更多 */ 只记一位?: boolean; 没存?: { 名: string; 原因: string }[]; /** AI 要点是「没总结出来」：给「再总结一次」钮 */ 可再总结?: boolean; 待办?: 待办项[] }): 卡片 {
  return 控长((上限) => 造选客户(x, 上限));
}
function 造选客户(x: Parameters<typeof 卡_选客户>[0], 点上限: number): 卡片 {
  const 名们 = x.候选名们.slice(0, 候选上限);
  return 壳(头("orange", x.原因.includes(直写没开话) ? "认出了客户，请确认" : x.重名 ? "有几位重名客户，请选一位" : "没认出是哪位客户，请选"), [
    文本(截(x.原因, 点上限 > 0 ? 要点上限 : 40)),
    ...(x.AI要点 && 点上限 > 0 ? [文本(`AI 要点：${截(x.AI要点, 点上限)}`)] : []),
    ...待办行(x.待办),
    ...名们.map((n, i) => ({ tag: "button", type: "default", text: 纯(n), width: "fill", behaviors: 回调({ act: "pick", i, ...(x.版 !== undefined ? { v: x.版 } : {}) }) })),
    ...(x.搜索链接 ? [{ tag: "button", type: "primary", text: 纯("到系统里搜客户"), width: "fill", behaviors: [{ type: "open_url", default_url: x.搜索链接 }] }] : []),
    ...(x.可再总结 ? [再总结钮] : []),
    ...(x.只记一位 ? [说明(只记一位话)] : []),
    说明("也可以直接回复客户名"),
    说明(x.收到),
    ...没存行(x.没存),
    ...语音行(x.语音),
  ]);
}

export function 卡_写前确认(x: { /** 写前确认卡的选版：写入 / 不是这位钮带上（字段 sv），回名改人后旧卡的钮对不上就作废 */ 版?: number; 客户名: string; 记忆话?: string; 项目?: 项目判; 联系人?: 选联系人; 项目链接?: string | null; /** 「不能」那句后面的「去建项目」 */ 建项目链接?: string | null; 要点?: string; 项们: 勾选项[]; 语音?: { 段数: number; 总秒: number }; 没存?: { 名: string; 原因: string }[]; 可再总结?: boolean; 待办?: 待办项[] }): 卡片 {
  return 控长((上限) => 造写前确认(x, 上限));
}
function 造写前确认(x: Parameters<typeof 卡_写前确认>[0], 点上限: number): 卡片 {
  const 项 = x.项目;
  const sv = x.版 !== undefined ? { sv: x.版 } : {};
  // 几个在推项目：写入按钮换成项目按钮（都是表单提交，勾选的附件照带）；其余情况一个「写入」
  const 人 = x.联系人;
  // 点过项目、客户一位联系人都没有：这颗「写入」带着刚点的那个项目（几个项目时不带就会被当成旧卡，点了不写，T-1381）
  const 点过 = 项?.种 === "多个" && 人?.项目id ? 项.选.项们.findIndex((p) => p.id === 人.项目id) : -1;
  const 写钮 = { tag: "button", name: "write", type: "primary", form_action_type: "submit", text: 纯("写入"), behaviors: 回调({ act: "write", ...sv, ...(项?.种 === "单个" && 项.项目id && 项.出卡于 !== undefined ? { v: 项.出卡于, p: 项.项目id } : 项?.种 === "多个" && 点过 >= 0 ? { i: 点过, v: 项.选.出卡于, p: 人!.项目id } : {}) }) };
  // 认不出联系人（T-0727）：写入钮换成联系人按钮 + 记为项目进程；一位都没有的留着「写入」，加完联系人回头点
  const 联系人钮 = 人 && [
    ...(人.项们.length ? 人.项们.map((c, i) => ({ tag: "button", name: `contact${i}`, type: i === 0 ? "primary" : "default", form_action_type: "submit", width: "fill", text: 纯(`联系人：${c.name || "（没写姓名）"}`), behaviors: 回调({ act: "contact", i, ...sv }) })) : [写钮]),
    ...人.进程项目们.map((p, i) => ({ tag: "button", name: `process${i}`, type: "default", form_action_type: "submit", width: "fill", text: 纯(人.进程项目们.length > 1 ? `${记为进程钮}：${截(p.name, 20)}` : 记为进程钮), behaviors: 回调({ act: "process", i, ...sv }) })),
  ];
  const 写入钮 = 联系人钮 ? 联系人钮 :
    项?.种 === "多个"
      ? 项.选.项们.map((p, i) => ({ tag: "button", name: `write${i}`, type: i === 0 ? "primary" : "default", form_action_type: "submit", width: "fill", text: 纯(项.选.售后 ? `记售后回访：${项目钮字(p, 项.选.项们, 34)}` : 项目钮字(p, 项.选.项们)), behaviors: 回调({ act: "write", i, v: 项.选.出卡于, p: p.id, ...sv }) }))
      : [写钮];
  return 壳(头("blue", "认出了客户，要写入吗"), [
    文本(`认出是 ${x.客户名}，要写入吗？`),
    ...(x.记忆话 ? [文本(x.记忆话)] : []),
    ...(项?.种 === "单个" ? [文本(`将记到项目：${项.项目名}`)] : []),
    ...(项?.种 === "多个" && !人 ? [文本(项.选.售后 ? "这位客户只有已交付的项目，选一个记售后回访：" : `这位客户有 ${项.选.项们.length + 项.选.更多} 个在推项目，请点一个，这条记到哪个项目：`)] : []),
    ...(项?.种 === "不能" && 项.话 ? [文本(项.话)] : []),
    ...(项?.种 === "不能" && x.建项目链接 ? [{ tag: "button", type: "default", text: 纯("去建项目"), behaviors: [{ type: "open_url", default_url: x.建项目链接 }] }] : []),
    ...(x.要点 && 点上限 > 0 ? [文本(`AI 要点：${截(x.要点, 点上限)}`)] : []),
    ...(x.可再总结 ? [再总结钮] : []),
    ...待办行(x.待办),
    勾选表单(x.项们, 写入钮),
    ...(项?.种 === "多个" && 项.选.更多 > 0
      ? [说明(项.选.售后 ? `还有 ${项.选.更多} 个放不下，请到客户页记。` : `还有 ${项.选.更多} 个项目放不下，请在系统里选。${x.项目链接 ? "" : "（到「飞书消息」页选项目）"}`), ...(x.项目链接 ? [{ tag: "button", type: "primary", text: 纯(项.选.售后 ? "打开客户页" : "在系统里选"), width: "fill", behaviors: [{ type: "open_url", default_url: x.项目链接 }] }] : [])]
      : []),
    { tag: "button", type: "default", text: 纯("不是这位"), behaviors: 回调({ act: "notthis", ...sv }) },
    ...没存行(x.没存),
    ...语音行(x.语音),
  ]);
}

/** 点完以后的结果卡（没有按钮，防再点） */
export function 卡_结果(x: { 标题: string; 色?: "green" | "grey" | "orange"; 正文: string }): 卡片 {
  return 壳(头(x.色 ?? "grey", x.标题), [文本(x.正文)]);
}

/** 发送用的消息体（msg_type=interactive，content 是卡片 JSON 字符串） */
export function 卡消息体(卡: 卡片): { msg_type: "interactive"; content: string } {
  return { msg_type: "interactive", content: JSON.stringify(卡) };
}

/** 回调里表单提交的勾选：form_value 里 键 → boolean；只认键合法的，其余忽略 */
export function 读表单勾选(formValue: unknown, 全部键: string[]): Set<string> {
  const 勾 = new Set<string>();
  const v = formValue && typeof formValue === "object" ? (formValue as Record<string, unknown>) : {};
  for (const k of 全部键) if (v[k] === true || v[k] === "true") 勾.add(k);
  return 勾;
}
