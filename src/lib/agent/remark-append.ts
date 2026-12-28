/**
 * X³ 改备注（T-1497）：人说「加一句」、或没说清的，接在旧备注后面；明说改成 / 清空的才整段换。
 * 判断只看员工原话，不信模型报的：模型给整段还是只给新句说不准，猜错一次旧备注就没了。拿不准一律按追加。
 */
import { 打码还原, 有对不上的码, 通知文字打码 } from "@/lib/enterprise/notice-mask";

export const 备注上限 = 2000;
export type 备注写法 = "追加" | "整段" | "局部";

const 加词 = "再加|再补|再记|再写|追加|添加|补充|加|补|添|续|记|写";
const 换词 = "改成|改为|换成|换为|更新成|更新为|修改成|修改为|替换|清空|清掉|清除|删|去掉|改掉|重写|重新写|覆盖";
const 否定 = new RegExp(`(?:不要|不用|不能|不许|别|勿)[^，]{0,6}?(?:${换词}|${加词})(?:了|掉)?`, "g");
/** 「刚加的那句」「写的那段」说的是哪一句，不是要做什么 */
const 动词 = new RegExp(`(${换词})|(?:${加词})(?!的)`);
/** 换的必须就是备注：换词紧挨「备注」，或中间是「某某公司的」。「客户想清空库存」这种说的是客户，不算 */
const 前面换 = new RegExp(`(?:替换|清空|清掉|清除|删|去掉|改掉|重写|重新写|覆盖)(?:掉|了|一下)*(?:这个|这位|这条|原来|之前|现在|所有|全部|客户|旧|老|[^，]{0,20}的)*$`);
const 填充 = /^(?:里面|里|中|上)?的?(?:内容|字|东西|话)?(?:全部|全都|都|所有|整个|整段|直接|统一|先|给我|帮我|请|要|\s)*(?:内容)?$/;
/** 说了换成什么；只说清空、删掉的没有 */
const 换成 = /改成|改为|换成|换为|更新|修改|替换|重写|重新写|覆盖/;

export function 判备注写法(原话: string | null | undefined): 备注写法 {
  const 句们 = (原话 ?? "")
    .replace(/「[^」]*」|『[^』]*』|“[^”]*”|"[^"]*"/g, "")
    .split(/[，,。；;！!？?\n]/)
    .map((s) => s.replace(/[：:].*$/, "").replace(否定, ""))
    .filter((s) => s.includes("备注"));
  let 判: 备注写法 | null = null;
  for (const 句 of 句们) {
    const i = 句.indexOf("备注");
    const 后 = 句.slice(i + 2), 中 = 动词.exec(后);
    // 后面的「写 X」「加 X」算追加；后面没动词才看紧挨在前面的（清空备注、删掉备注里的电话）
    if (中 ? !中[1] : !前面换.test(句.slice(0, i))) return "追加";
    const 之间 = 中 ? 后.slice(0, 中.index) : 后;
    const 整 = 填充.test(之间), 局部 = !整 && /^(?:里|中|上|的|第)/.test(之间);
    if (!整 && !局部) return "追加";
    // 「备注要换成环保袋」「备注都改成走海运了」多半说的是货；「把备注都改成」才是动备注
    if (整 && 中 && /成|为/.test(中[1]) && /先|都|全部|所有|整个|统一|直接|要/.test(之间) && !/把|将/.test(句.slice(0, i))) return "追加";
    判 = 局部 || 判 === "局部" ? "局部" : "整段";
  }
  return 判 ?? "追加";
}

/** 模型看到的旧备注是打过码的，抄回来按库里原文认回；认不回、或一个样子对上几个号的回 null，星号不进库。旧备注自己写着的星号放行 */
export function 备注认回(给: string, 旧: string): string | null {
  if (!给.includes("*") || 给 === 旧) return 给;
  const 码 = 通知文字打码(旧);
  let 出 = 码 !== 旧 ? 给.split(码).join(旧) : 给;
  for (const k of new Set(出.match(/\d{2,3}\*{4}\d{2,4}/g) ?? [])) {
    if (旧.includes(k)) continue;
    const [甲, 乙] = 打码还原(`${k} ${k}`, [旧]).split(" ");
    if (甲 !== 乙) return null;
  }
  出 = 打码还原(出, [旧]);
  if (有对不上的码(出, [旧])) return null;
  return (出.match(/[0-9A-Za-z_+-]{0,3}\*{4}[0-9A-Za-z]{0,4}/g) ?? []).every((k) => 旧.includes(k)) ? 出 : null;
}

const 掐 = (s: string) => s.replace(/^[\s，,。；;、]+/, "").trimEnd();
const 齐 = (s: string) => s.replace(/[\s，,。；;、！!？?]/g, "");
const 拆句 = (s: string) => s.match(/[^。；;！!？?\n]+[。；;！!？?\n]*/g) ?? [];

export type 拼出 = { 值: string } | { 已有: true } | { 错: string };
export const 认不回话 = "备注里有打码的号码，对不上原来的号，没法存：只写要加的那句，或把带星号的地方重写";

/** 旧备注 + 换行 + 新句。抄回来的旧备注去掉，旧的里已有的整句不再加；放不下就说清，不截 */
export function 接备注(旧: string, 给: string): 拼出 {
  const 回 = 备注认回(给, 旧);
  if (回 === null) return { 错: 认不回话 };
  const 底 = 旧.trimEnd();
  let 新 = 回.trim();
  if (底.trim()) {
    if (新.startsWith(底) && (/[。；;！!？?]$/.test(底) || /^(?:$|[\s，,。；;、])/.test(新.slice(底.length)))) 新 = 新.slice(底.length);
    const 有 = new Set([底, ...拆句(底)].map(齐));
    新 = 掐(拆句(新).filter((s) => 齐(s) && !有.has(齐(s))).join(""));
  }
  if (!新) return { 已有: true };
  const 值 = 底.trim() ? `${底}\n${新}` : 新;
  return 值.length > 备注上限 ? { 错: `备注放不下：原来 ${底.length} 字，要加 ${新.length} 字，最多 ${备注上限} 字。请先到页面上精简原来的备注` } : { 值 };
}

/** 局部改：模型该给改好的整段。和旧备注头尾对得上的不到三成，多半只给了改的那几个字，照写会丢其余的 */
function 像整段(旧: string, 新: string): boolean {
  let 头 = 0, 尾 = 0;
  const 短 = Math.min(旧.length, 新.length);
  while (头 < 短 && 旧[头] === 新[头]) 头++;
  while (尾 < 短 - 头 && 旧[旧.length - 1 - 尾] === 新[新.length - 1 - 尾]) 尾++;
  return !旧 || (头 + 尾) / 旧.length >= 0.3;
}

type 参 = Record<string, unknown>;
type 回 = { summary: string; data: { error: string } };
const 退 = (话: string): { 回: 回 } => ({ 回: { summary: 话, data: { error: 话 } } });

/** 出改档案 / 改渠道卡前，把模型给的备注换成要存的全文。别的卡、没提备注的原样返回 */
export function 理备注<T extends 参>(kind: string, a: T, 现值: Readonly<Record<string, string>> | null | undefined, 原话: string | null | undefined): { a: T } | { 回: 回 } {
  const 渠道 = kind === "update_channel";
  if ((!渠道 && kind !== "update_customer") || !现值) return { a };
  const 改 = a.changes;
  const 列 = Array.isArray(改) ? (改 as { field?: unknown; value?: unknown }[]) : null;
  const 是 = (x: { field?: unknown } | null) => x?.field === "remark";
  const 给 = 渠道 ? a.remark : 列 ? 列.find(是)?.value : (改 as 参 | null | undefined)?.remark;
  if (给 === undefined || (给 !== null && typeof 给 !== "string") || (渠道 && !给?.trim())) return { a };

  const 换上 = (值: string): { a: T } => 渠道 ? { a: { ...a, remark: 值 } }
    : { a: { ...a, changes: 列 ? 列.map((x) => (是(x) ? { ...x, value: 值 } : x)) : { ...(改 as 参), remark: 值 } } };
  const 拿掉 = (话: string): { a: T } | { 回: 回 } => {
    if (渠道) return [a.ownerName, a.phone].some((x) => typeof x === "string" && x.trim()) ? { a: { ...a, remark: "" } } : 退(话);
    const 余 = 列 ? 列.filter((x) => !是(x)) : Object.fromEntries(Object.entries(改 as 参).filter(([k]) => k !== "remark"));
    return Object.keys(余).length ? { a: { ...a, changes: 余 } } : 退(话);
  };

  const 旧 = 现值.remark ?? "", 新 = 给 ?? "";
  const 判 = 判备注写法(原话);
  // 只说清空、没说换成什么，模型却给了字：多半是把说客户的话听成了清空，照追加
  const 写法 = 判 === "整段" && 新.trim() && !换成.test(原话 ?? "") ? "追加" : 判;
  if (写法 === "追加") {
    if (!新.trim()) return 拿掉("没有要加进备注的话；要清空备注，请明说「清空备注」");
    const r = 接备注(旧, 新);
    return "错" in r ? 退(r.错) : "已有" in r ? 拿掉("备注里已经有这句，没有再加") : 换上(r.值);
  }
  const 值 = 备注认回(新, 旧);
  if (值 === null) return 退(认不回话);
  if (写法 === "局部" && !像整段(旧, 值)) return 退("只改备注里的一处：请给改好以后的整段备注，没改的字照抄");
  return 换上(值);
}
