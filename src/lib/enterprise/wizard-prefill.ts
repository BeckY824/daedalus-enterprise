/**
 * 新建客户弹窗「粘贴聊天」「拍名片」（T-1457）：认出几样东西 → 只填空着的格。纯函数，组件在 projects/new/WizardPrefill.tsx
 */
import type { 稿, 多的号, 名片记 } from "@/app/(app)/projects/new/wizard-draft-type";
import { 带进联系人 } from "@/lib/biz-core/contact-format";
import { 全称像人名 } from "./fullname-hint";
import { 每人最多号码 } from "@/lib/biz-core/customer-v2";

export type 认出的号 = { kind: "phone" | "landline" | "whatsapp"; value: string };
export type 认出 = { 公司?: string; 联系人?: string; 电话们: 认出的号[]; 微信?: string; 没认准?: boolean };

const 公司后缀 = "(?:有限责任公司|股份有限公司|有限公司|股份公司|集团|研究院|研究所)";
const 引子 = "(?:公司(?:名称?)?\\s*[:：]|我们公司(?:是|叫)|我们是|我是|这边是|这里是)";
const 汉名 = "[\\u4e00-\\u9fa5A-Za-z0-9（）()·&]";
const 带后缀 = new RegExp(`${汉名}{2,30}?${公司后缀}`, "g");
const 带引子 = new RegExp(`${引子}\\s*(${汉名}{2,30}?(?:${公司后缀}|公司|工厂|厂))`, "g");
const 英文公司 = /\b[A-Z][A-Za-z0-9&.'-]*(?: [A-Z&][A-Za-z0-9&.'-]*){0,5},? (?:Co\.?,? ?Ltd|Ltd|LLC|Inc|GmbH)\b\.?/g;
const 不是名 = /^(?:我们?|你们?|贵|这个?|那个?|哪|什么|一家|是)/;

const 手机 = /(?<![\dA-Za-z_])(?:\+?86[- ]?)?(1[3-9]\d[- ]?\d{4}[- ]?\d{4})(?!\d)/g;
const 国际号 = /\+(?!86)\d(?:[- ]?\d){6,14}(?!\d)/g;
const 座机 = /(?<!\d)0\d{2,3}-\d{7,8}(?!\d)/g;
const 微信号 = /(?:微信号?|V信|(?<![A-Za-z])(?:wechat|weixin|wx|vx))(?:\s*(?:号|id))?\s*(?:是|[:：])?\s*([A-Za-z][-_A-Za-z0-9]{5,19}|1[3-9]\d{9})(?![-_A-Za-z0-9])/gi;

export const 消息头 = /^(.{1,20}?)\s+(?:(?:\d{2,4}[-/.年])?\d{1,2}[-/.月]\d{1,2}日?\s+)?\d{1,2}[:：]\d{2}(?::\d{2})?$/;
export const 说话人 = /^([\u4e00-\u9fa5]{1,6}|[A-Za-z][A-Za-z ]{0,15})[:：]/;
export const 字段名 = /电话|手机|微信|公司|联系|邮箱|地址|座机|传真|^(?:tel|phone|mobile|wechat|wx|vx|add|email)$/i;

/** 同事（和「我」）说的话单拎出来：里面的号、公司多半是我方的 */
function 分说话人(文: string, 同事: readonly string[]): { 客: string; 我方: string } {
  const 名们 = ["我", ...同事].map((x) => x.trim()).filter(Boolean);
  const 客: string[] = [], 我方: string[] = [];
  let 是我方 = false;
  for (const 行 of 文.split(/\r?\n/)) {
    const 头 = 行.trim().match(消息头)?.[1] ?? 行.trim().match(说话人)?.[1];
    if (头 && !字段名.test(头)) 是我方 = 名们.some((n) => 头 === n || (n.length > 1 && 头.startsWith(n)));
    (是我方 ? 我方 : 客).push(行);
  }
  return { 客: 客.join("\n"), 我方: 我方.join("\n") };
}

const 去重 = (们: string[]) => [...new Set(们)];
const 找手机 = (文: string) => 去重([...文.matchAll(手机)].map((m) => m[1].replace(/[- ]/g, "")));
const 找国际 = (文: string) => 去重((文.match(国际号) ?? []).map((x) => x.replace(/[- ]/g, "")));

/** 从粘贴的聊天里用规则抽电话、微信号、公司名。分不清是谁的（我方说的、不止一个）就不填，记 没认准 */
export function 抽聊天(原: string, 同事: readonly string[]): 认出 {
  const 文 = 原.slice(0, 5000);
  const { 客, 我方 } = 分说话人(文, 同事);
  let 没认准 = 找手机(我方).length + 找国际(我方).length + [...我方.matchAll(微信号)].length > 0;
  const 只一个 = (们: string[]) => {
    if (们.length > 1) 没认准 = true;
    return 们.length === 1 ? 们[0] : undefined;
  };
  const 号 = 只一个([...找手机(客), ...找国际(客)]);
  const 固话 = 只一个(去重(客.match(座机) ?? []));
  let 微信 = 只一个(去重([...客.matchAll(微信号)].map((m) => m[1])));
  if (!微信 && 号 && /微信(?:同号|同手机|就是(?:这个|手机))/.test(客)) 微信 = 号;
  const 引出 = [...客.matchAll(带引子)].map((m) => m[1]);
  const 公司们 = 去重([...引出, ...(引出.length ? [] : (客.match(带后缀) ?? [])), ...(客.match(英文公司) ?? [])])
    .filter((x) => !不是名.test(x));
  const 公司 = 只一个(公司们);
  return {
    公司, 微信, 没认准,
    电话们: [...(号 ? [{ kind: "phone" as const, value: 号 }] : []), ...(固话 ? [{ kind: "landline" as const, value: 固话 }] : [])],
  };
}

const 键 = (v: string) => v.replace(/[^0-9A-Za-z]/g, "").replace(/^86(?=1\d{10}$)/, "").toLowerCase();

export const 另一个人话 = "这张可能是另一个人的";
export const 手填还在话 = "原来手填的号码还留着，请核对";

const 认出人 = (认: 认出) => { const 公司 = 认.公司?.trim() || ""; return 认.联系人?.trim() || (公司 && 全称像人名(公司) ? 公司 : ""); };
export const 有认到 = (认: 认出) => !!(认.公司 || 认.联系人 || 认.微信 || 认.电话们.length);

/**
 * 一张表单只收一个人的名片（含聊天截图）。姓名已有字时，认出的姓名要和它一致；收过一张的，还要和上一张认出的一致：
 * 人把姓名改成乙再拍乙，表单里的号码还是上一张那位的，也要先问。空格、大小写不算差别
 */
export function 可能是另一个人(d: 稿, 认: 认出): boolean {
  if (!有认到(认)) return false;
  const 键名 = (s: string) => s.replace(/\s+/g, "").toLowerCase();
  const 表 = 键名(d.联系人.name), 人 = 键名(认出人(认));
  if (!d.名片记 && !表) return false;
  return !(人 && 人 === 表 && (!d.名片记 || 人 === 键名(d.名片记.人)));
}

/** 记下这张名片（或这段聊天）往哪些格填了什么（前后两份稿一比就知道），和之前几张的并在一起 */
export function 记一笔(前: 稿, 后: 稿, 认: 认出, 栏: "名片记" | "粘贴记" = "名片记"): 稿 {
  if (!有认到(认)) return 后;
  const 旧 = 前[栏];
  const 记: 名片记 = { ...旧, 人: 认出人(认) || 旧?.人 || "", 号们: [...(旧?.号们 ?? [])] };
  if (后.客户.name !== 前.客户.name) 记.公司 = 后.客户.name;
  if (后.联系人.name !== 前.联系人.name) 记.联系人 = 后.联系人.name;
  if (后.phone !== 前.phone) 记.主号 = { 值: 后.phone, 类型: 后.号码类型, 原类型: 前.号码类型 };
  记.号们.push(...(后.更多号码 ?? []).slice((前.更多号码 ?? []).length));
  return { ...后, [栏]: 记 };
}

/** 换成另一张之前：把名片和粘贴的聊天填进来、人没改过的格和号码撤掉；手填的、改过的不动，只有姓名例外：新的一张认出了姓名就让给它 */
export function 撤名片(d: 稿, 新的?: 认出): 稿 {
  const 出: 稿 = { ...d, 客户: { ...d.客户 }, 联系人: { ...d.联系人 }, 拍过名片: false, 名片记: undefined, 粘贴记: undefined };
  if (新的 && 认出人(新的)) 出.联系人.name = "";
  for (const 记 of [d.名片记, d.粘贴记]) if (记) 撤一笔(出, 记);
  return 出;
}

function 撤一笔(出: 稿, 记: 名片记): void {
  if (记.公司 && 出.客户.name === 记.公司) 出.客户.name = "";
  if (记.联系人 && 出.联系人.name === 记.联系人) 出.联系人.name = "";
  if (记.主号 && 出.phone === 记.主号.值 && 出.号码类型 === 记.主号.类型) {
    出.phone = "";
    出.号码类型 = 记.主号.原类型;
    // 查号时带进联系人那几格的号一起撤（人改过的不动）
    Object.assign(出.联系人, 带进联系人(出.联系人, 出.带过, "", "").改);
    出.带过 = {};
  }
  if (出.更多号码) 出.更多号码 = 出.更多号码.filter((x) => !记.号们.some((y) => y.kind === x.kind && y.value === x.value));
}

/** 把认出的几样填进空着的格；有字的格不动。返回新稿和填了哪几格（中文叫法） */
export function 填进稿(d: 稿, 认: 认出, 企业版: boolean, 客户叫法 = "客户"): { 稿: 稿; 已填: string[] } {
  const 出: 稿 = { ...d, 客户: { ...d.客户 }, 联系人: { ...d.联系人 } };
  const 已填 = new Set<string>();
  let 公司 = 认.公司?.trim() || "";
  let 人 = 认.联系人?.trim() || "";
  // 客户名写单位：认成公司的其实像人名，归联系人
  if (公司 && 全称像人名(公司)) { 人 ||= 公司; 公司 = ""; }
  if (公司 && !出.客户.name.trim()) { 出.客户.name = 公司; 已填.add(`${客户叫法}名称`); }
  if (人 && !出.联系人.name.trim()) { 出.联系人.name = 人; 已填.add("联系人"); }

  const 号们 = [...认.电话们];
  const 微信 = 认.微信?.trim() || "";
  const 已有 = () => new Set([出.phone, 出.联系人.phone, 出.联系人.wechat, ...(出.更多号码 ?? []).map((x) => x.value)].filter(Boolean).map(键));

  // 第一行主号
  if (!出.phone.trim()) {
    const 类 = 企业版 ? 出.号码类型 : "手机号";
    const i = 号们.findIndex((x) => x.kind === "phone");
    if ((!类 || 类 === "手机号") && i >= 0) {
      出.phone = 号们[i].value;
      if (企业版) 出.号码类型 = "手机号";
      号们.splice(i, 1);
      已填.add("电话");
    } else if (企业版 && 微信 && (!类 || 类 === "微信")) {
      出.phone = 微信;
      出.号码类型 = "微信";
      已填.add("微信");
    }
  }

  if (!企业版) {
    if (微信 && !出.联系人.wechat.trim()) { 出.联系人.wechat = 微信; 已填.add("微信"); }
    return { 稿: 出, 已填: [...已填] };
  }

  const 更多: 多的号[] = [...(出.更多号码 ?? [])];
  const 有 = 已有();
  const 加 = (kind: string, value: string, 叫: string) => {
    // 手机号和微信同号时两样都记：按类型分开认重
    const 重 = kind === "wechat"
      ? (出.号码类型 === "微信" && 键(出.phone) === 键(value)) || 更多.some((x) => x.kind === "wechat" && 键(x.value) === 键(value)) || 键(出.联系人.wechat) === 键(value)
      : 有.has(键(value));
    if (重 || 更多.length + 1 >= 每人最多号码) return;
    更多.push({ kind, value });
    有.add(键(value));
    已填.add(叫);
  };
  for (const x of 号们) 加(x.kind, x.value, "电话");
  if (微信) 加("wechat", 微信, "微信");
  if (更多.length !== (出.更多号码 ?? []).length) 出.更多号码 = 更多;
  return { 稿: 出, 已填: [...已填] };
}

/** 填完在按钮下面说的那一句 */
export function 填完话(认: 认出, 已填: readonly string[]): string {
  const 尾 = 认.没认准 ? "有的没认准，请自己填" : "";
  if (已填.length) return `已填：${已填.join("、")}，请核对${尾 ? `；${尾}` : ""}`;
  if (认.没认准) return "没认准，请自己填";
  return 有认到(认) ? "认出来的格里已经有字，没有改动" : "没认出能填的";
}
