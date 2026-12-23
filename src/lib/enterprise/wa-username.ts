/**
 * WhatsApp 用户名（T-0918，用户 12-23 定）：对方主动加过来、只看得到「@xxx」、看不到号码的。算有效联系方式，和号码一样全公司唯一（P-全局-09）。
 * 和已退役的 whatsapp（那是号码，E-1107 并进手机）是两类，kind 用新的 wa_username。
 *
 * 格式按 WhatsApp 官方开发文档「Business-scoped user IDs」里的用户名规则：3–35 位；只有英文字母、数字、点、下划线；至少一个字母；
 * 点不在头尾、不连着；不以 www. 开头；不以域名样的后缀结尾；不分大小写。开头可带一个 @（全角也认），统一存成「@小写」。
 * 纯函数，不引别的业务模块（contact-format、phone、导入都用）
 */
import { 全角转半角 } from "../fullwidth";

export const WA用户名种类 = "wa_username";
export const WA用户名叫法 = "WhatsApp 用户名";

export const 像WA用户名提示 = `像 WhatsApp 用户名，请到联系方式里选「${WA用户名叫法}」`;
/** 没有类型可选的几处：不指去选不了的地方，说清怎么办 */
export const 像WA用户名话 = {
  线索: "像 WhatsApp 用户名，电话格只填号码：请写进备注，转成客户后在联系人的联系方式里选「WhatsApp 用户名」",
  客户表单: "像 WhatsApp 用户名，这一格只填手机号：请先空着，建好客户后在联系人的联系方式里选「WhatsApp 用户名」",
  未归属: "像 WhatsApp 用户名，这里没有这一类：请先写进备注，挂到客户后在联系方式里选「WhatsApp 用户名」",
  导入: "像 WhatsApp 用户名，导入不认这一类，原样放进了备注，请导完到联系人的联系方式里选「WhatsApp 用户名」补上",
  同格导入: "像 WhatsApp 用户名，导入不认这一类，原文并进备注，请导完到联系人的联系方式里选「WhatsApp 用户名」补上",
  表格导入: "像 WhatsApp 用户名，导入不认这一类，原文并进备注；这一行要另有电话、邮箱或微信才导得进，导完再到联系人的联系方式里选「WhatsApp 用户名」补上",
} as const;

export const WA用户名格式话 = {
  纯数字: "用户名里要有字母；纯数字的是号码，请选「手机」填",
  格式: "格式不对：3–35 位英文字母、数字、点、下划线，点不能在头尾或连着，开头可以带 @",
} as const;

const 域名尾 = /\.(?:com|org|net|int|edu|gov|mil|arpa|html|htm|txt|xml)$/;

/** 值 = 存库的样子（@小写），键 = 查重键（不带 @，和 跨类键 同一个写法） */
export function 验WA用户名(原: string): { ok: true; 值: string; 键: string } | { ok: false; 因: "认不出" | "纯数字" | "格式" } {
  const s = 全角转半角(原).trim().replace(/^@\s*/, "").toLowerCase();
  if (!s || s.includes("*")) return { ok: false, 因: "认不出" };
  if (/^[+\d\s\-().]+$/.test(s) && /\d/.test(s)) return { ok: false, 因: "纯数字" };
  if (!/^[a-z0-9_.]{3,35}$/.test(s) || !/[a-z]/.test(s) || /^\.|\.$|\.\./.test(s) || s.startsWith("www.") || 域名尾.test(s)) return { ok: false, 因: "格式" };
  return { ok: true, 值: `@${s}`, 键: s };
}

/** 填在号码格里、@ 开头又带英文字母的：像 WhatsApp 用户名（「@138…」只有数字的是号码写错了，「@张三」是人名，都不算） */
export const 像WA用户名 = (v: string | null | undefined): boolean => /^\s*[@＠]/.test(v ?? "") && /[a-z]/i.test(全角转半角(v ?? ""));

/**
 * 导入的格子里连叫法一起写的（「WhatsApp 用户名：@demo」「WA 账号 @demo」）：去掉前面的叫法，回「@demo」；写明「用户名」的没带 @ 也认。
 * 不是这种写法的原样回（「WhatsApp：+44…」是号码，「wa@公司.com」是邮箱）
 */
export function 去WA前缀(v: string): string {
  const m = /^\s*(?:whatsapp|wa)(?:\s*(用户名|账号|帐号|号)\s*[:：]?\s*|\s*[:：]\s*|\s+)(\S.*)$/i.exec(v);
  if (!m) return v;
  if (/^[@＠]/.test(m[2])) return m[2];
  return m[1] === "用户名" && 验WA用户名(m[2]).ok ? `@${m[2]}` : v;
}

/** 导入：是「@xxx」（前面带着「WhatsApp 用户名：」这类叫法的先去掉）就写明是什么进备注、报一句怎么补，返回 true；不是返回 false */
export function 收WA用户名(原: string, 附加: string[], 报: (话: string) => void): boolean {
  const v = 去WA前缀(原);
  if (!像WA用户名(v)) return false;
  附加.push(`${WA用户名叫法}：${v.trim()}`);
  报(`「${v.trim()}」${像WA用户名话.导入}`);
  return true;
}

/*
 * 文字里写着的 WhatsApp 用户名（T-0918）：公海文字打码、复盘材料、X³ 沟通前速览三处共用这一份写法。在半角影子上匹配。
 * 前面要写着 WhatsApp / WA（「加我 @…」「在 WA 上 @…」「Iowa @…」不算，免得误伤 @同事；「wa@公司.com」是邮箱）：
 *   - 后面 @xxx：叫法（用户名 / 账号 / 号 / ID / 昵称）可有可无，中间的冒号、等号、「是」、空格可连着几个；
 *     @ 写在括号里的，名字后面要紧跟括号、逗号这些才算（「WhatsApp（@同事 跟一下）」不算）
 *   - 没写 @：写明「用户名」的都算；「账号 / 号 / ID」后面要有冒号这些、名字里要有字母，后面跟着 @ 的是邮箱不算
 */
const 接 = "[\\s:=是]*";
const 名 = "[a-z0-9_][a-z0-9_.]{2,34}";
const 不是邮箱 = "(?![a-z0-9_.+-]*@)";
const 文字里用户名 = new RegExp(
  `((?<![a-z])(?:whatsapp|wa(?![a-z0-9_@.+-]))\\s*(?:` +
    `(?:用户名|账号|帐号|号|id|昵称)?(?:${接}@\\s*|${接}\\(${接}@\\s*(?=${名}\\s*(?:[),;、/]|$)))` +
    `|用户名(?:${接}|${接}\\(\\s*(?=${名}\\s*\\)))${不是邮箱}` +
    `|(?:账号|帐号|号|id)\\s*[:=是]${接}${不是邮箱}(?=[0-9_.]*[a-z])` +
  `))(${名}(?:\\s*[、/]\\s*@\\s*${名})*)`,
  "gi",
);

/** 文字里写着的 WhatsApp 用户名逐个交给 换（只给 @ 后面的名字），其余字不动；「WA：@甲、@乙」顿号、斜杠连着的几个都算 */
export function 逐个WA用户名(s: string, 换: (名: string) => string): string {
  const 影 = 全角转半角(s).replace(/\u3000/g, " ");
  let 出 = "", 到 = 0;
  for (const m of 影.matchAll(文字里用户名)) {
    const 起 = (m.index ?? 0) + m[1].length;
    for (const x of m[2].matchAll(new RegExp(名, "gi"))) {
      const i = 起 + (x.index ?? 0);
      出 += s.slice(到, i) + 换(s.slice(i, i + x[0].length));
      到 = i + x[0].length;
    }
  }
  return 出 + s.slice(到);
}

const 格里用户名 = new RegExp(
  `(?:(?<![a-z])(?:whatsapp|wa)(?![a-z0-9_@.+-])\\s*(?:(?:用户名|账号|帐号|号|id|昵称)?[\\s:=是(]*@\\s*|用户名${接}${不是邮箱})` +
    `|(?<=^\\s*|[,;/、\\n(]\\s*|\\d\\s+)@\\s*)(?=[0-9_.-]*[a-z])([a-z0-9_.-]+)`,
  "gi",
);

/**
 * 导入的电话格里和别的号写在一起的用户名（「WA：@demo / 139…」「139…（@demo）」，前后顺序都行）：拆出来。
 * 名们 = 带 @ 的用户名；余 = 去掉它们以后剩下的（几段用「 / 」连），调用方照电话格往下认。一个用户名都没有回 null
 */
export function 拆出WA用户名(v: string): { 名们: string[]; 余: string } | null {
  const 名们: string[] = [];
  const 剩 = 全角转半角(v).replace(格里用户名, (_m, x: string) => { 名们.push(`@${x}`); return "/"; });
  if (!名们.length) return null;
  const 段 = 剩.split(/[,;/、\n]+/).map((x) => x.replace(/^[\s)]+|[\s(]+$/g, "")).filter(Boolean);
  return { 名们, 余: 段.join(" / ") };
}

/** 用户名格里填的「没有」：none / unknown / 无 / - 这类，当空（T-0950） */
const 占位词 = /^@?\s*(?:none|unknown|null|nil|n\/?a|无|没有|暂无|未知|[-—–_/\\]+)$/i;
const 是占位词 = (v: string) => 占位词.test(全角转半角(v).trim());

const 整名 = "[a-z0-9_][a-z0-9_.]*[a-z0-9_](?!\\.?[a-z0-9_+@-])";
const 备注里名 = [
  // 整行就是「WhatsApp：@xxx」「WhatsApp @xxx」
  new RegExp(`^\\s*(?:whatsapp|wa)\\s*:?\\s*@\\s*(${整名})\\s*$`, "i"),
  // 写明「WhatsApp 用户名 / 账号」：带 @ 的；没带 @ 的后面要断开（「用户名 wait for him」不算），「账号」还要有冒号
  new RegExp(`(?<![a-z])(?:whatsapp|wa)\\s*(?:用户名|账号|帐号)${接}@\\s*(${整名})`, "i"),
  new RegExp(`(?<![a-z])(?:whatsapp|wa)\\s*(?:用户名${接}|(?:账号|帐号)\\s*[:=是]${接})(${整名})(?=\\s*(?:$|[,;、。()/|]))`, "i"),
];
/** 企业版导入从备注认用户名（T-0950）：会存成联系方式，比打码用的 逐个WA用户名 认得窄；「已在 WhatsApp @同事 跟进」不算。没有回 null */
export function 备注里WA用户名(备注: string): string | null {
  for (const 行 of 全角转半角(备注).split(/\r?\n/)) {
    for (const re of 备注里名) {
      const m = re.exec(行);
      if (!m || 是占位词(m[1])) continue;
      const r = 验WA用户名(m[1]);
      if (r.ok) return r.值;
    }
  }
  return null;
}

/**
 * 企业版粘贴 / Excel 导入的一格（T-0950）：认出里面的用户名，规整成存库的样子。整格是名 = 「WhatsApp 用户名」那一列，不带 @ 也认。
 * 值们 = 认得的；错 = 头一个格式不对的说法；余 = 去掉用户名剩下的。一个像用户名的都没有回 null；占位词当空
 */
export function 认用户名格(v: string, 整格是名: boolean): { 值们: string[]; 错: string | null; 余: string } | null {
  const 去 = 去WA前缀(v);
  if (整格是名 && 是占位词(去.replace(/^\s*(?:whatsapp|wa)\s*(?:用户名|账号|帐号)?\s*[:：]?\s*/i, ""))) return { 值们: [], 错: null, 余: "" };
  const 拆 = 拆出WA用户名(v) ?? (整格是名 || 像WA用户名(去) ? { 名们: [去], 余: "" } : null);
  if (!拆) return null;
  const 值们: string[] = [];
  let 错: string | null = null;
  for (const 名 of 拆.名们) {
    if (是占位词(名)) continue;
    const r = 验WA用户名(名);
    if (r.ok) { if (!值们.includes(r.值)) 值们.push(r.值); }
    else 错 ??= `${WA用户名叫法}「${名.trim()}」${r.因 === "认不出" ? "认不出来" : WA用户名格式话[r.因]}`;
  }
  return { 值们, 错, 余: 拆.余 };
}
