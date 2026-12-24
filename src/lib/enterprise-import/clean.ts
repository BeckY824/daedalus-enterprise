/**
 * 清洗：原始记录 + 映射 → 待写的记录 + 问题清单。试跑和正式导入、之后的同步都走这一个函数，结果一模一样。
 *
 * 这里不碰库：我们这边已有的东西（对照表、客户名、电话、商机名）由调用方查好装进 本地索引 传进来。
 *
 * 清洗做的事：
 *   - 按列映射把原列落到标准字段；映射成「进备注」的列拼成「表头：值」进备注（跟进进内容），一格不丢
 *   - 负责人、阶段、线索状态、跟进方式、跟进状态按映射换成我们的值；对不上的用默认值 + 记一笔「提醒」
 *   - 客户状态、客户类型（企业版字典）和启用的选项一字不差才落，对不上原样进备注；客户类型先过 客户类型对照（mapping.ts），
 *     原表空着、写的是意向客户这类阶段的都落「暂不确认」（字典里没启用这项就不落）；意向客户顺带补 B 级（级别那格空着才补）
 *   - 电话、日期、金额、赢率按我们的格式认；认不出的原样进备注 + 提醒，不硬塞
 *   - 同一批里同号、外部 ID 不同 → 认作同一家，后一条并进前一条（名字不同另提醒）；名字很像但号不同 → 疑似重名，照写、提醒
 *   - 联系人 / 商机 / 跟进挂客户：先认所属客户 ID，再认客户名（本批里唯一、或我们这边唯一）；认不出整条跳过。
 *     只给了客户名称、没挂上的记「按名称挂不上」（P-抬头-16：没有全称的客户只能按所属客户 ID 挂），报告里逐行列出
 *   - 客户名称（全称）可以空（P-抬头-16）：照导、记一条「没有全称」提醒，不拿联系人名、国家补名；
 *     空名不参与按名查重（我们这边、本批都不比名字，只比号），也不算「同名」「名字很像」
 *   - 客户：对照表里有 → 落到那条；没导过、撞了我们这边的客户（见下面查重）→ 整条跳过；否则新建
 *   - 规则认不出的格子先查 m.格式（AI 清洗补认的 / 人在报告里改的，见 ai-clean.ts），查到的照规则再认一遍才用；
 *     m.同一家 认作同一家的两家客户，后一家并进前一家。并进去的那条空着的格子、别名、另一个号带到前一条上
 *   - 电话格里写的是邮箱 / 微信 / WhatsApp 的放进对应的格子；一格几个号的第一个当电话，其余进备注
 *   - 联系人的手机 / 邮箱 / 微信和我们这边已有的联系人、或本批前面一条撞了（同类型同查重键，P13 第 2 条）：照写，
 *     提醒「号码重复」并带上撞到的那位（报告里能点进去），不并、不跳过——是不是同一个人、要不要挂过去由人定
 *   - 占位假号（全同数字、一串 0、顺序数字，M-导入-36）：电话 / WhatsApp / 座机里的不写进去、不参与查重（不撞我们这边、本批不拿它并），提醒一笔
 *   - 内贸归档（映射了归档档位）的「全部电话」（M-导入-34）：按「 / 」拆，一家多号全留——纯数字的第一个当电话、其余进备注「另一个电话」；
 *     带字母的整段当微信（不截数字），第一个进微信、其余进备注「另一个微信」；看不出是号也不带字母的（「无」这类）原样进备注
 *   - 客户的「座机」列（M-导入-24）不单独落库：电话那格空着就当电话认，否则进备注「座机：…」（和它以前算电话别名时一个结果）
 *   - 客户的「归档档位」列（M-导入-23）：A1 / A2 / B / C / D / E 认出来落 archiveTier，认不出原样进备注 + 提醒
 *   - 查重（M-导入-24 归档导入定的口径，M-导入-29 起普通导入也一样，不再分）：没导过的客户只要电话 / WhatsApp / 座机
 *     任一个号撞了我们这边客户的号（本地索引.归档号），或客户名称一样（名键），整条跳过、记原因，不连上、不补空；
 *     原来普通导入的「同号连上只补空、同名只提醒照建」不要了。本批内部同号合并、同名提醒照老规矩
 *   - 同名不同号放行（M-导入-29 续）：名字撞上时，这一行和那家（已有客户，或本批前面同名的那条）两边都有 10 位以上的号、
 *     且没一个相同 → 不算重复、照常导入，问题清单里记一条「同名不同号放行」（提醒级，报告按类可数）；任一边没号仍按名字算重复跳过
 */
import { 清微信 } from "../enterprise/contact-format";
import { createHash } from "node:crypto"; import { 拆出账号名, 是用户名值, 要手机号话 } from "../enterprise/at-name";
import { CUSTOMER_SOURCES, FOLLOW_TYPES, OPP_STAGES, STAGE_PROBABILITY, TRADE_SOURCES } from "../constants";
import { 国家候选, 认国家 } from "../customer-extra";
import { 联系人号查重键 } from "../enterprise/customer-v2";
import { businessDayjs } from "../business-clock";
import { parseDateInput } from "../date-input";
import { 认日期 } from "../import/plan";
import { 去联系人名渠道词, 原名备注 } from "./contact-name";
import { 企业版 } from "../enterprise/switch";
import { 认WA格, 是WA列, 外贸缺号话, 号认不出话 } from "./wa-phone";
import { 查电话, 号键, 号码带着字, 号码粘着字母 } from "../phone";
import { 是占位号 } from "../placeholder-phone";
import { 无负责人占位名 } from "../pool";
import { 导入落暂停话 } from "../enterprise/receive-pause";
import { 旧分配方式转五值 } from "../enterprise/dict-kinds";
import { 拆多人, 进备注, 输单, 对客户类型, 客户类型留空, 客户类型未定, 客户类型等级, 值说法 } from "./mapping";
import { 第一个节点, 是结局 } from "../project/nodes";
import { 结局默认节点, 节点所在阶段 } from "./project-values";
import { 企业级别, 规整地址, 简称上限, 性别们, 爱好上限, 联系人地址上限, 认生日, 是国内, 国内叫法, type 客户地址 } from "../enterprise/customer-v2";
import { 没国家认得出, 国内地名级别 } from "../enterprise/cn-place";
import { 默认币种, 认币种, 币种名 } from "../currency";
import { 认归档档位 } from "../enterprise/archive-tier";
import { 成交需求上限 } from "../project/profile-rules";
import { 实体顺序, 必填, 字段中文, type 原始记录, type 实体, type 映射, type 问题, type 待写, type 格式类 } from "./types";
import { 全角转半角 } from "../fullwidth";
import { 认金额, 金额字记号 } from "../money-input";
import { hasVisibleText } from "../form-validation";

/** 我们这边已有的东西，调用方从库里查好传进来。键都已规整过（见下面的 名键 / 号键） */
export type 本地索引 = {
  /** `${实体}|${外部ID}` → 我们这边的 id（以前导过的） */
  引用: Map<string, string>;
  /** `${实体}|${外部ID}` → 上次导入时的指纹（没给就都当有变化） */
  指纹?: Map<string, string>;
  /** 客户名键 → 客户 id（可能多个） */
  客户名: Map<string, string[]>;
  /** 号键 → 客户 id（可能多个） */
  客户号: Map<string, string[]>;
  /** `${客户id}|${商机名键}` → 商机 id（可能多个） */
  商机名: Map<string, string[]>;
  /** 企业版字典里启用着的客户状态（custStatus）。没给 = 不认，原系统的客户状态一律进备注 */
  客户状态?: readonly string[];
  /** 渠道名键 → 渠道 id（启用中的；渠道全称和「渠道名称」那一段都认，一段对上几家的不认）。没给 = 来源只存文字，不挂渠道 */
  渠道?: Map<string, string>;
  /** 企业版字典里启用着的客户分配方式（字典 assign 的五值，T-0304）。没给 = 不认，原系统的分配方式一律进备注 */
  分配方式?: readonly string[];
  /** 企业版字典里启用着的客户类型（custType）。没给 = 不认，一律进备注 */
  客户类型?: readonly string[];
  /** `${kind}|${查重键}` → 我们这边有这个号的联系人（kind = phone / email / wechat，键见 联系人号查重键）。没给 = 不查 */
  联系人号?: Map<string, 已有联系人[]>;
  /**
   * 导入查重（M-导入-24 / 29，归档和普通导入共用）：归档号键 → 有这个号的客户 id 们。号取客户电话、客户 WhatsApp、联系人手机、
   * 子表里客户 / 联系人身上的手机 / 座机 / WhatsApp。没给 = 只按客户电话和客户名查
   */
  归档号?: Map<string, string[]>;
  /**
   * 回收站里的号（企业版，P-删-08「导入查重也算回收站里的号码（撞上的那行不导、提示去捞回）」，审核 11-18 P1-3）：
   * 删了的客户身上的号、在用客户名下删了的联系人的号，按 归档号键 规整。在用的没撞、这里撞了 = 这一行不导。没给 = 不查
   */
  回收站号?: ReadonlySet<string>;
  /**
   * 1215A-06 归档导入接「接收关」：负责人 id → 为什么此刻不接收（手动暂停 / 禁止、回收满、本人关了接收；休息日不算，导入是运维动作）。
   * 清洗时负责人落到这些人的客户 / 线索 / 项目行整条不导（预览标「负责人暂停接收」），请管理员改对照后重新试跑。没给 = 不查
   */
  不接收负责人?: ReadonlyMap<string, "暂停" | "禁止" | "回收满" | "关了">;
};

/** 号码撞到的我们这边那位联系人：名字 + 主客户（报告里点进主客户页） */
export type 已有联系人 = { id: string; name: string; customerId: string; customerName: string };

/** 没有全称的客户靠这几格（或原系统 ID）认出是哪家 */
const 认人格 = ["phone", "landline", "whatsapp", "wechat", "email"] as const;

/** 导入的联系人要查重的几格：标准字段 → ContactMethod.kind 和报告里的叫法 */
export const 联系人查重格 = [["phone", "phone", "手机"], ["email", "email", "邮箱"], ["wechat", "wechat", "微信"]] as const;

export const 空索引 = (): 本地索引 => ({ 引用: new Map(), 客户名: new Map(), 客户号: new Map(), 商机名: new Map() });

/**
 * 导入查重用的号键（M-导入-24，M-导入-29 起普通导入共用）：联系人号查重键 的 phone 口径（去空格横杠括号、+86 / 0086 前缀不算），
 * 规整完得是 10 位以上的纯数字才算——11 位手机、带区号的座机、带国家码的 WhatsApp；光 7、8 位的本地座机号不拿来撞（别的城市可能同号）
 */
export function 归档号键(v: string | null | undefined): string {
  const k = 联系人号查重键("phone", v);
  return /^\d{10,}$/.test(k) ? k : "";
}

/** Excel 把长号存成数字后显示的科学计数法（「8.61391E+12」「1.3912E+10」） */
export const 是科学计数 = (v: string): boolean => /^[+＋]?\d+(?:\.\d+)?[Ee]\+?\d{1,2}$/.test(v.trim());

/** 名字比较用的键：去空白、全角转半角、小写 */
export function 名键(s: string): string {
  return 全角转半角(s)
    .replace(/[\s　]/g, "")
    .toLowerCase();
}

/**
 * 导入查重（M-导入-24 归档导入定的口径，M-导入-29 起普通导入和客户页旧导入抽屉都用这一个）：
 * 号（电话 / 另一个号 / WhatsApp / 座机，一格几个号逐个比）或客户名撞了我们这边的客户 → 撞在哪的说法（带上撞的号或名字）；没撞 = null。
 * 号按 归档号键 比（+86 / 0086、空格横杠不算，不足 10 位不比）；给了 客户号 的再按 号键 整串比一遍客户电话（短号也算）。
 * 名字按 名键 比（空白、全半角、大小写不算）。
 * 名字撞上时再看号（同名不同号放行）：旧系统里不少客户名是泛称（「某总」「某地 咨询某产品」），光按名字会把不同客户当成重复。
 * 这一行和那家已有客户两边都有有效号键（≥10 位）、且没有一个相同 → 不算重复，照常导入（报告里记「同名不同号放行」）；
 * 任一边没有有效号键 → 名字一样仍算重复。同名的有几家时，只要有一家算重复就跳过、说那一家；全都不算才放行
 */
export function 撞已有客户(本地: Pick<本地索引, "客户名" | "客户号" | "归档号">, name: string, 号们: readonly (string | null | undefined)[]): string | null {
  const 论 = 查已有客户(本地, name, 号们);
  return 论 && "撞" in 论 ? 论.撞 : null;
}

/** 查已有客户的结论：撞 = 算重复（说撞在哪）；放行 = 只是同名、两边号码都不同，照常导入；null = 没撞 */
export type 查重结论 = { 撞: string; 依据?: string } | { 放行: string } | null;

/** 这一行能拿来比的号键（归档号键，≥10 位；占位假号不算；一格几个号逐个拆） */
export function 行号键们(号们: readonly (string | null | undefined)[]): Set<string> {
  const 键们 = new Set<string>();
  for (const v of 号们) {
    for (const 段 of String(v ?? "").split(/[,，;；/、\n]+/)) {
      if (是占位号(段)) continue;
      const k = 归档号键(段);
      if (k) 键们.add(k);
    }
  }
  return 键们;
}

/** 已有客户 id → 他身上的有效号键（由 归档号 / 客户号 反查；索引建好后不改，同一份只算一遍） */
const 反查缓存 = new WeakMap<object, Map<string, Set<string>>>();
function 客户号键们(本地: Pick<本地索引, "客户号" | "归档号">): Map<string, Set<string>> {
  const 钥 = 本地.归档号 ?? 本地.客户号;
  const 有 = 反查缓存.get(钥);
  if (有) return 有;
  const 反 = new Map<string, Set<string>>();
  const 记 = (k: string, ids: readonly string[]) => {
    if (!k) return;
    for (const id of ids) {
      const a = 反.get(id);
      if (a) a.add(k);
      else 反.set(id, new Set([k]));
    }
  };
  for (const [k, ids] of 本地.归档号 ?? []) 记(归档号键(k), ids);
  for (const [k, ids] of 本地.客户号) 记(归档号键(k), ids);
  反查缓存.set(钥, 反);
  return 反;
}

export function 查已有客户(本地: Pick<本地索引, "客户名" | "客户号" | "归档号">, name: string, 号们: readonly (string | null | undefined)[]): 查重结论 {
  for (const v of 号们) {
    for (const 段 of String(v ?? "").split(/[,，;；/、\n]+/)) {
      // 占位假号不参与查重（M-导入-36）：十几家客户都写 11111111111，不能拿它认成同一家
      if (是占位号(段)) continue;
      const k = 归档号键(段);
      const 们 = (k ? 本地.归档号?.get(k) : undefined) ?? (段.trim() ? 本地.客户号.get(号键(段.trim())) : undefined) ?? [];
      if (们.length) return { 撞: `号码 ${段.trim()} 和我们这边已有的${们.length > 1 ? ` ${们.length} 个` : ""}客户撞了` };
    }
  }
  const 同名 = name ? (本地.客户名.get(名键(name)) ?? []) : [];
  if (!同名.length) return null;
  const 说名 = `我们这边已经有叫「${name}」的客户${同名.length > 1 ? `（${同名.length} 个）` : ""}`;
  const 我的 = 行号键们(号们);
  if (!我的.size) return { 撞: 说名, 依据: "这一条没有 10 位以上的号码可比，按名字算重复" };
  const 反 = 客户号键们(本地);
  for (const id of 同名) {
    const 它的 = 反.get(id);
    if (!它的?.size) return { 撞: 说名, 依据: `同名的${同名.length > 1 ? "其中一家" : "那家"}没有 10 位以上的号码可比，按名字算重复` };
    if ([...它的].some((k) => 我的.has(k))) return { 撞: 说名, 依据: "同名且号码相同" };
  }
  return { 放行: `${说名}，但两边号码都不同，不算重复，照常导入（同名不同号放行）` };
}

/** 表里「国家 / 地区」那格写的是国内泛称（大区、「国内」）：当中国，不当一个外国 */
const 国内泛称 = /^(国内|境内|内地|华东|华南|华北|华中|西南|西北|东北)(地区)?$/;

/**
 * 表头「国家」「地区」「国家地区」（country，老外贸档案那格）在企业版也落客户地址的国家（审核 11-18 P0-1：原来只进 CustomerExtra.country，
 * 页面不显示、区域也不读，城市却进了客户地址、被补成「中国」，国外客户成了大陆 / 内贸）。表里另有「地址国家」列的照旧用那一列。
 *   - 中国的各种写法、国内泛称（华东、国内）→ 中国；
 *   - 写的是国内省 / 市（「浙江」「杭州」，cn-place.ts 像国内地名）→ 中国，这一格摆进省或市（表里省 / 市那格空着才摆）；
 *   - 别的（美国、USA、香港、Italy）→ 照写，常见英文写法认成中文（customer-extra.ts 认国家；AI 清洗认过的先用认过的）。
 * 空 = null
 */
export function 国家列落地址(原: string | null | undefined, 认过?: string | null): Partial<客户地址> | null {
  const t = String(原 ?? "").trim();
  if (!t) return null;
  if (是国内(t) || 国内泛称.test(t)) return { addrCountry: 国内叫法 };
  const 级 = 国内地名级别(t);
  if (级) return { addrCountry: 国内叫法, ...(级 === "省" ? { addrProvince: t } : { addrCity: t }) };
  const 国 = 认过 || 认国家(t) || t;
  return { addrCountry: 是国内(国) ? 国内叫法 : 国 };
}

/**
 * 导入查重的号索引（M-导入-24 / 29）：客户电话、客户 WhatsApp、联系人手机、子表里客户 / 联系人身上的手机 / 座机 / WhatsApp，
 * 都按 归档号键 规整 → 有这个号的客户 id 们。只算 看得见 里的客户（删了进回收站的不算撞）
 */
export function 归档号索引(看得见: ReadonlySet<string>, 号们: Iterable<{ v: string | null | undefined; customerId: string }>): Map<string, string[]> {
  const 归档号 = new Map<string, string[]>();
  for (const { v, customerId } of 号们) {
    const 键 = 归档号键(v);
    if (!键 || !看得见.has(customerId)) continue;
    const 们 = 归档号.get(键);
    if (!们) 归档号.set(键, [customerId]);
    else if (!们.includes(customerId)) 们.push(customerId);
  }
  return 归档号;
}

/** 回收站撞号（P-删-08，审核 11-18 P1-3）：这一行哪个号撞上了回收站里的号（返回那个号原文）；没撞 / 没给索引 = null。占位假号、不足 10 位的不比（同 查已有客户） */
export function 撞回收站(本地: Pick<本地索引, "回收站号">, 号们: readonly (string | null | undefined)[]): string | null {
  if (!本地.回收站号?.size) return null;
  for (const v of 号们) {
    for (const 段 of String(v ?? "").split(/[,，;；/、\n]+/)) {
      if (是占位号(段)) continue;
      const k = 归档号键(段);
      if (k && 本地.回收站号.has(k)) return 段.trim();
    }
  }
  return null;
}

/** 回收站撞号那一行的说法 */
export const 回收站撞号话 = (号: string) => `号码 ${号} 撞上了回收站里的客户，这一条不导；要用回那位，在「新增客户」或首页录入时填这个号查重，从回收站捞回`;

/** 疑似重名用的公司名键：再去掉括号、标点和「有限公司」这类尾巴。只用来提醒，不拿来合并 */
export function 公司名键(s: string): string {
  return 名键(s)
    .replace(/[(\[【][^)\]】]*[)\]】]/g, "")
    .replace(/[.,·、，。\-_'"“”‘’]/g, "")
    .replace(/(股份有限公司|有限责任公司|有限公司|集团公司|集团|公司|co\.?ltd|ltd|inc|llc|corp)$/i, "");
}

export type 清洗结果 = { 待写: 待写[]; 问题: 问题[] };

export type 标准 = { 值: Record<string, string>; 附加: string[] };

/** 一条原始记录按列映射拆成：标准字段的值（同一字段多列时取第一格有值的）+ 要拼进备注的「表头：值」 */
export function 拆(r: 原始记录, 列: Record<string, string>): 标准 {
  const 值: Record<string, string> = {};
  const 附加: string[] = [];
  for (const [h, raw] of Object.entries(r.字段)) {
    const v = (raw ?? "").trim();
    const std = 列[h];
    if (!v || !std) continue;
    if (std === 进备注) 附加.push(`${h}：${v}`);
    else if (!值[std]) 值[std] = v;
  }
  return { 值, 附加 };
}

function 指纹(x: unknown): string {
  return createHash("sha1").update(JSON.stringify(x)).digest("hex").slice(0, 20);
}

function 拼备注(...段: (string | undefined | null)[]): string | null {
  const s = 段.filter((x) => x && x.trim()).join("\n");
  return s || null;
}

/** 项目成交钱那五格（迁移 097），非项目模式进备注的顺序 */
const 成交钱列 = ["dealDemand", "contractAmount", "contractCurrency", "depositAmount", "depositCurrency"] as const;

/** 是 / 否：关键联系人这种格子 */
function 认是否(v: string): boolean {
  return /^(是|y|yes|true|1|√|✓|主|主要|关键)$/i.test(v.trim());
}

/** 金额：搬到 lib/money-input（11-17：AI 卡金额框也用它，浏览器端要能 import），这里照旧导出给导入和老用例 */
export { 认金额 };

/** 赢率：「60%」「60」「0.6」都认成 60。认不出返回 null */
export function 认赢率(v: string): number | null {
  const s = v.trim().replace(/[%％]$/, "");
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  let n = Number(s);
  if (n > 0 && n < 1 && s.includes(".")) n *= 100;
  return n >= 0 && n <= 100 ? Math.round(n) : null;
}

/**
 * 跟进时间要带时分（同一天几次跟进得排得出先后）。日期部分走大批导入的 认日期（同一套写法），
 * 再认后面的「14:30」「14:30:05」或 Excel 序列号的小数部分。认不出返回 null
 */
export function 认时间(v: string): Date | null {
  const d = 认日期(v);
  if (!d) return null;
  // +0800 这种不带冒号的时区也算写明了，规整成 +08:00
  const s = v.trim().replace(/(\d:\d{2}(?::\d{2}(?:\.\d+)?)?)([+-]\d{2})(\d{2})$/, "$1$2:$3");
  // 写明了时区的（浏览器解析 xlsx 变成的 ISO 串）本来就是一个确定的时刻，不再当墙钟
  if (/(?:Z|[+-]\d{2}:\d{2})$/.test(s)) {
    const 时刻 = parseDateInput(s);
    if (时刻) return 时刻;
  }
  // 认日期 落的是业务时区那一天的零点，时分也要按业务时区设：原来 d.setHours 按进程时区，
  // 本机伦敦跑导入时所有沟通时间早 16–17 小时（11-02）。没有业务时区（桌面端）businessDayjs 就是本机时区，和原来一样
  const 设时分 = (那天: Date, h: number, m: number, sec: number) => businessDayjs(那天).hour(h).minute(m).second(sec).millisecond(0).toDate();
  if (/^\d{4,6}\.\d+$/.test(s)) {
    // 连日期一起取整到秒：23:59:59.9 进到第二天零点时日期跟着进，不会日期进一次、时分又进一次
    const 总秒 = Math.round(Number(s) * 86400);
    const 秒 = 总秒 % 86400;
    return 设时分(认日期(String(Math.floor(总秒 / 86400))) ?? d, Math.floor(秒 / 3600), Math.floor((秒 % 3600) / 60), 秒 % 60);
  }
  const t = /[\sT日](\d{1,2})[:：](\d{2})(?:[:：](\d{2}))?/.exec(s);
  if (t) {
    const [h, m, sec] = [Number(t[1]), Number(t[2]), Number(t[3] ?? 0)];
    if (h < 24 && m < 60 && sec < 60) return 设时分(d, h, m, sec);
  }
  return d;
}

export const 国家们: string[] = 国家候选.flatMap((g) => g.国家);
export const 来源们: string[] = [...new Set<string>([...CUSTOMER_SOURCES, ...TRADE_SOURCES])];

/** 一格按类再认一遍：AI 回的、人改的都要过这一关，认不出返回 null（不用） */
export function 校验格式(类: 格式类, v: string): string | null {
  const s = v.trim();
  if (!s) return null;
  if (类 === "金额") {
    const n = 认金额(s);
    return n === null ? null : String(n);
  }
  if (类 === "日期" || 类 === "时间") {
    const d = 类 === "日期" ? 认日期(s) : 认时间(s);
    if (!d) return null;
    const 年 = businessDayjs(d).year();
    return 年 >= 1990 && 年 <= 2100 ? s : null;
  }
  return (类 === "国家" ? 国家们 : 来源们).includes(s) ? s : null;
}

/** 商机状态列：赢 / 输 / 进行中 */
function 认商机状态(v: string): "WON" | "LOST" | "OPEN" {
  if (/赢|成交|签约|won/i.test(v) && !/未成交/.test(v)) return "WON";
  if (/输|丢|失败|未成交|lost|关闭|closed/i.test(v)) return "LOST";
  return "OPEN";
}

/** 跟进记录的状态：大多是已完成；「待办 / 未完成」算待处理 */
function 认跟进记录状态(v: string): string {
  if (/待|未完成|计划|todo|pending/i.test(v)) return "待处理";
  if (/已发送|sent/i.test(v)) return "已发送";
  return "已完成";
}

/** 客户级别只认企业版的 S / A / B / C（定稿 P5 第 23 条）：「S级」「a类」认成大写一个字母，老的 D 并进 C，别的认不出 */
function 认等级(v: string): string | null {
  const m = /^([a-dsA-DS])(类|級|级|档|$)/.exec(v.trim());
  return m ? 企业级别(m[1]) : null;
}

/** 企业版客户 / 联系人的新几格（迁移 072）：只有认出来的才放进 值（逐格留空：空的不带这一格，不会清掉我们这边的） */
type 新格 = Record<string, string>;

/** 客户的外贸几格：落 CustomerExtra，写的时候从 值 里分出来 */
export const 客户附加列 = ["email", "wechat", "whatsapp", "country", "source", "level", "website"] as const;
/** 客户主表上企业版的新几格（迁移 072）：简称、地址四格、分配方式 */
export const 客户新列 = ["shortName", "addrCountry", "addrProvince", "addrCity", "addrDistrict", "assignWay", "archiveTier"] as const;
/** 联系人主表上企业版的新几格（迁移 072）：性别、生日、爱好、地址 */
export const 联系人新列 = ["gender", "birthday", "hobby", "address"] as const;

type 号 = { phone: string; email?: string; wechat?: string; whatsapp?: string; 另: string[] };

export function 清洗(记录: readonly 原始记录[], m: 映射, 本地: 本地索引 = 空索引()): 清洗结果 {
  const 问题们: 问题[] = [];
  const 出问题 = (r: 原始记录, 级别: 问题["级别"], 类别: 问题["类别"], 说明: string) => 问题们.push({ 级别, 类别, 实体: r.实体, 外部ID: r.外部ID, 行号: r.行号, 出处: r.出处, 说明 });
  /** 企业版：WhatsApp 列的号码按手机号导（T-0982）；见用户名 = 这一行出现过 WhatsApp 用户名；见坏号 = 出现过认不出的号 */
  const 转手机 = 企业版();
  let 见用户名 = false, 见坏号 = false;
  const 缺号 = (): Partial<待写> => (见坏号 || 见用户名 ? { 外贸缺号: 见坏号 ? "认不出" : "用户名" } : {});
  const 去账号名 = (r: 原始记录, v: string | undefined) => { const 拆 = v ? 拆出账号名(v) : null; if (拆) 见用户名 = true; if (拆) 出问题(r, "提醒", "格式不对", `「${拆.名们.join("、")}」没写进去：${要手机号话}`); return 拆 ? 拆.余 || undefined : v; }; // 同格的手机号留着（用户 12-23）
  const 是用户名 = (r: 原始记录, v: string): boolean => 是用户名值(v) && (见用户名 = true, 出问题(r, "提醒", "格式不对", `「${v.trim()}」没写进去：${要手机号话}`), true);
  /** 1215A-06：这一行的负责人此刻不接收（手动暂停 / 禁止、回收满、本人关接收）→ 记「跳过」并返回 true，调用方整条不导 */
  const 被拦负责人 = (r: 原始记录, id: string | null | undefined, 起?: number): boolean => {
    const 种 = id ? 本地.不接收负责人?.get(id) : undefined;
    if (!种) return false;
    if (起 !== undefined) 问题们.splice(起); // 这一行此前记的提醒不用留，只留「不导」这一条
    出问题(r, "跳过", "负责人暂停接收", `${导入落暂停话(种)}，这一条不导；请先把这位负责人在对照里改成别的成员（或等他恢复接收）再重新试跑`);
    return true;
  };

  /** 1215A-06c：因负责人暂停接收被拦下的客户（外部 ID + 名键）；挂在它们名下的项目 / 联系人报告里说「负责人暂停接收」，不说「找不到客户」 */
  const 被拦客户 = new Set<string>();

  /** 内贸归档导入（映射里有归档档位那一列）：客户电话格按「全部电话」拆（M-导入-34） */
  const 归档导入 = Object.values(m.列.customer ?? {}).includes("archiveTier");

  const 按类: Record<实体, 原始记录[]> = { customer: [], contact: [], lead: [], opportunity: [], followup: [] };
  for (const r of 记录) 按类[r.实体]?.push(r);

  const 待写们: 待写[] = [];
  /** 本批里写下来的客户 / 商机：外部 ID → 待写；客户名键 → 外部 ID 们 */
  const 批客户 = new Map<string, 待写>();
  const 批客户名 = new Map<string, string[]>();
  /** 本批客户：外部 ID → 这一条能拿来比的号键（同名不同号放行看它；并进来的那条的号也算在主条上） */
  const 批号键 = new Map<string, Set<string>>();
  const 批商机 = new Map<string, 待写>();
  /** 本批联系人的号：`${kind}|${查重键}` → 先出现的那条 */
  const 批联系人号 = new Map<string, 原始记录>();

  const 负责人 = (r: 原始记录, 写法: string | undefined): string => {
    // 跟进那一格是跟进人，不是负责人；跟进不进公海，没人可落时记在占位账号名下（11-03 完成度 D7-6）
    const 跟进 = r.实体 === "followup";
    const 叫 = 跟进 ? "跟进人" : "负责人";
    const 没人落 = 跟进 ? `记在「${无负责人占位名}」名下` : `不落到任何人，进公海（挂「${无负责人占位名}」）`;
    if (!写法) {
      出问题(r, "提醒", "负责人空着", m.默认负责人Id ? `原系统没写${叫}，先落到默认负责人名下` : `原系统没写${叫}，也没指定默认负责人：${没人落}`);
      return m.默认负责人Id;
    }
    const id = m.负责人[写法];
    const 几个 = 拆多人(写法);
    if (id && 几个.length) 出问题(r, "提醒", "负责人有几个", `${叫}写了 ${几个.length} 个人（${写法}），我们一条只有一个${叫}，按映射落到其中一个名下，其余的人请导完再看要不要协作`);
    if (id) return id;
    出问题(r, "提醒", "负责人对不上", `${叫}「${写法}」对不上我们这边的成员，${m.默认负责人Id ? "先落到默认负责人名下" : `也没指定默认负责人：${没人落}`}`);
    return m.默认负责人Id;
  };

  /** 原表创建人 → 在职账号：同负责人的名字 / 邮箱对法（m.负责人），重名 / 对不上 / 没写都返回 undefined（记导入账号） */
  const 创建人 = (写法: string | undefined): string | undefined => (写法 && m.负责人[写法]) || undefined;

  /**
   * 电话格：是号码就规整；写的是邮箱 / 「微信：xx」/「WhatsApp：xx」的放进对应的格子；
   * 一格几个号（逗号、斜杠、顿号隔开）第一个当电话，其余的放进「另」；都不是就原样进备注
   */
  /** 科学计数法的号：记一笔提醒、原文进备注「电话（待核对）」 */
  const 科学计数待核对 = (r: 原始记录, v: string, 附加: string[]) => {
    附加.unshift(`电话（待核对）：${v}`);
    出问题(r, "提醒", "格式不对", `电话「${v}」是表格改成科学计数法的号，后几位已经丢了，没当号码，原样放进了备注待核对`);
  };

  /** 号码带着说明（「13800001111（微信同号）」）：号码照收，原文进备注「电话原文」、报告里说一句（11-17 复盘第 4 类：说明不再悄悄丢） */
  const 带字原文 = (r: 原始记录, v: string, 号: string, 附加: string[]) => {
    附加.push(`电话原文：${v}`);
    出问题(r, "提醒", "格式不对", `电话「${v}」按 ${号} 导入，号码以外的字连同原文放进了备注`);
  };

  /** 占位假号（M-导入-36）：是就记一笔提醒、返回 true，调用方丢掉这个号 */
  const 丢占位 = (r: 原始记录, v: string | undefined, 标签: string): boolean => {
    if (!v || !是占位号(v)) return false;
    出问题(r, "提醒", "格式不对", `${标签}「${v.trim()}」是占位号码（全同数字、一串 0 或顺序数字），没写进去、不拿来查重`);
    return true;
  };

  /**
   * 内贸归档的「全部电话」（M-导入-34）：按「 / 」（和逗号顿号这些）拆，一家多号全留。
   * 纯数字的认成电话；带字母的整段当微信、不截数字；带「微信：」「WhatsApp：」前缀的照前缀放；
   * 带汉字的有 7 位以上连续数字才当号认（「13800001111（微信同号）」），否则原样进备注；占位号丢掉
   */
  const 拆全部电话 = (r: 原始记录, t: string, 附加: string[]): 号 => {
    const 号们: string[] = [];
    const 微信们: string[] = [];
    let whatsapp: string | undefined;
    const 段们 = t.split(/[,，;；/／、\n]+/).map((x) => x.trim()).filter(Boolean);
    for (const x of 段们) {
      if (丢占位(r, x, "电话")) continue;
      const 前缀 = /^(微信|weixin|wechat|wx|vx|whatsapp|wa)号?\s*[:：\s]\s*(\S.*)$/i.exec(x);
      if (前缀 && /^(微信|weixin|wechat|wx|vx)$/i.test(前缀[1])) {
        微信们.push(前缀[2].trim());
        continue;
      }
      if (前缀) {
        if (!丢占位(r, 前缀[2], "WhatsApp") && !是用户名(r, 前缀[2])) {
          if (!whatsapp) whatsapp = 前缀[2].trim();
          else 附加.push(`另一个 WhatsApp：${前缀[2].trim()}`);
        }
        continue;
      }
      // 科学计数法（「8.61391E+12」）：表格把长号存成了数字，后几位已经丢了，不当号也不当微信，原样进备注待核对（11-17）
      if (是科学计数(x)) {
        科学计数待核对(r, x, 附加);
        continue;
      }
      // 带字母的：英文分机写法（「… ext 12」「… x12」）还是号，其余整段当微信
      const 分机号 = /^\+?[\d\s\-()（）.]+(?:ext\.?|x)\s*\d{1,6}$/i.test(x);
      if (/[A-Za-z]/.test(x) && !分机号) {
        微信们.push(x);
        continue;
      }
      const 纯数字 = 分机号 || /^[+＋]?[\d０-９\s\-()（）.－—–]+(?:(?:转|分机|#)\d{1,6})?$/.test(x);
      if (纯数字 || /\d{7,}/.test(x.replace(/[\s\-]/g, ""))) {
        const p = 查电话(x, { 必填: false });
        if (p.ok && p.phone) {
          号们.push(p.phone);
          // 「13800001111（微信同号）」这类：号码取出来，原文进备注、报告里说一句（11-17 复盘第 4 类：原来说明悄悄丢了）
          if (号码带着字(x)) 带字原文(r, x, p.phone, 附加);
          continue;
        }
      }
      附加.push(`电话：${x}`);
      出问题(r, "提醒", "格式不对", `电话「${x}」看不出是个号码，原样放进了备注`);
    }
    const [首, ...余] = 号们;
    const [微信, ...余微信] = 微信们;
    附加.push(...余微信.map((x) => `另一个微信：${x}`));
    if (段们.length > 1 && 号们.length + 微信们.length > 1)
      出问题(r, "提醒", "格式不对", `全部电话里拆出 ${号们.length} 个号${微信们.length ? `、${微信们.length} 个微信` : ""}，第一个号当电话、第一个微信进微信，其余放进了备注`);
    return { phone: 首 ?? "", 另: 余, ...(微信 ? { wechat: 微信 } : {}), ...(whatsapp ? { whatsapp } : {}) };
  };

  const 认电话 = (r: 原始记录, v: string | undefined, 附加: string[], 全部电话 = false): 号 => {
    if (!v) return { phone: "", 另: [] };
    // 前缀和分隔符先看：「WhatsApp: +1 415…」「138…/139…」整格丢给 查电话 也能认出一个号，会把其余的吞掉
    const t = v.trim(), 去后 = 去账号名(r, t); if (去后 !== t) return 认电话(r, 去后, 附加, 全部电话);
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) {
      出问题(r, "提醒", "格式不对", `电话格里写的是邮箱「${t}」，放进了邮箱`);
      return { phone: "", email: t, 另: [] };
    }
    const 前缀 = /^(微信|weixin|wechat|wx|vx|whatsapp|wa)号?\s*[:：\s]\s*(\S.*)$/i.exec(t);
    if (前缀) {
      const 微信 = /^(微信|weixin|wechat|wx|vx)$/i.test(前缀[1]);
      if (!微信 && (丢占位(r, 前缀[2], "WhatsApp") || 是用户名(r, 前缀[2]))) return { phone: "", 另: [] };
      出问题(r, "提醒", "格式不对", `电话格里写的是${微信 ? "微信" : " WhatsApp "}「${t}」，放进了${微信 ? "微信" : " WhatsApp "}`);
      return 微信 ? { phone: "", wechat: 前缀[2].trim(), 另: [] } : { phone: "", whatsapp: 前缀[2].trim(), 另: [] };
    }
    if (全部电话) return 拆全部电话(r, t, 附加);
    // 科学计数法（「8.61391E+12」）：表格把长号存成了数字，后几位已经丢了，不当号，原样进备注待核对（11-17）
    if (是科学计数(t)) {
      科学计数待核对(r, t, 附加);
      return { phone: "", 另: [] };
    }
    /*
      字母数字混写的一整串（「sqin13800000011」「wxid_abc175…」）：整段按微信，不截里面的数字当电话（M-导入-34，11-17 员工反馈：
      原来截出 13800000011 存成了电话）。英文分机写法（「… ext 12」）照旧是号；带冒号、空格这些的（「Tel: 138…」）照旧往下认
    */
    if (/[A-Za-z]/.test(t) && /^[A-Za-z0-9_\-.]+$/.test(t) && !/^\+?[\d\s\-()（）.]+(?:ext\.?|x)\s*\d{1,6}$/i.test(t)) {
      出问题(r, "提醒", "格式不对", `电话格里写的「${t}」字母数字混写，整段按微信号放进了微信，没截里面的数字当电话`);
      return { phone: "", wechat: t, 另: [] };
    }
    const 全段 = t.split(/[,，;；/、\n]+/).map((x) => x.trim()).filter(Boolean);
    const 段 = 全段.filter((x) => !丢占位(r, x, "电话"));
    if (!段.length) return { phone: "", 另: [] };
    if (段.length > 1) {
      /*
        号码和字母连着写的那段（「138… / sqin175…」）：整段当微信、不截里面的数字当电话（同 拆全部电话，11-17 复盘第 4 类）；
        别的段都是号才这样拆，不然交给下面整格认
      */
      const 粘段 = 段.filter((x) => 号码粘着字母(x));
      const 号段 = 段.filter((x) => !号码粘着字母(x));
      const 号们 = 号段.map((x) => 查电话(x, { 必填: false }));
      if (号段.length && 号们.every((x) => x.ok)) {
        const [首, ...余] = 号们.map((x) => (x.ok ? x.phone : ""));
        const [微信, ...余微信] = 粘段;
        附加.push(...余微信.map((x) => `另一个微信：${x}`));
        出问题(r, "提醒", "格式不对", 粘段.length
          ? `电话格里有 ${号段.length} 个号、${粘段.length} 段号码和字母连着写（像微信号）：第一个号当电话、第一段放进了微信，其余放进了备注，没截里面的数字当电话`
          : `电话格里有 ${段.length} 个号，第一个当电话，其余放进了备注`);
        // 哪一段带着说明（「微信同号」）：整格原文也进备注，说明不丢（11-17 复盘第 4 类）
        if (号段.some((x) => 号码带着字(x))) 附加.push(`电话原文：${t}`);
        return { phone: 首, 另: 余, ...(微信 ? { wechat: 微信 } : {}) };
      }
    }
    // 去掉了占位号的，剩下的那一个号单独认
    if (段.length < 全段.length) v = 段.join(" / ");
    /*
      号码和字母连着写、前后还带着别的字的（「微信 sqin175…」「Tel138…」）：不截里面的数字当电话（11-17 复盘第 4 类），
      原样进备注、报告里说清
    */
    if (号码粘着字母(v)) {
      附加.unshift(`电话：${v}`);
      出问题(r, "提醒", "格式不对", `电话「${v}」号码和字母连着写，像微信号或账号，没截里面的数字当电话，原样放进了备注`);
      return { phone: "", 另: [] };
    }
    const p = 查电话(v, { 必填: false });
    if (p.ok) {
      // 号码带着说明（「13800001111（微信同号）」「手机：138…」）或写了两个号：号码取出来，原文进备注、报告里说一句（原来说明悄悄丢了）
      if (p.phone && 号码带着字(v)) 带字原文(r, v, p.phone, 附加);
      return { phone: p.phone, 另: [] };
    }
    附加.unshift(`电话：${v}`);
    出问题(r, "提醒", "格式不对", `电话「${v}」看不出是个号码，原样放进了备注`);
    return { phone: "", 另: [] };
  };

  /** WhatsApp 格：认得出的号当手机号；用户名不写；认不出但带 5 位以上数字的原文进备注待核对、别的说明文字进备注；占位内容当空格 */
  const 收WA = (r: 原始记录, v: string | undefined, 附加: string[]): string[] => {
    if (!v) return [];
    const { 号们, 待核, 用户名, 说明 } = 认WA格(v);
    for (const x of 待核) {
      if (丢占位(r, x, "WhatsApp")) continue;
      见坏号 = true;
      附加.push(`WhatsApp（待核对）：${x}`);
      出问题(r, "提醒", "格式不对", `「${x}」：${号认不出话}；照这样导入的话不当号码，原文放进备注待核对`);
    }
    for (const x of 用户名) {
      见用户名 = true;
      出问题(r, "提醒", "格式不对", `「${x}」没写进去：${要手机号话}`);
    }
    附加.push(...说明.map((x) => `WhatsApp：${x}`));
    return 号们;
  };
  /** 没对上字段的 WhatsApp 列（「WhatsApp 号码」、联系人 / 线索表里的）：原来原样进备注，企业版按手机号认 */
  const 收没对上的WA = (r: 原始记录, 列: Record<string, string>, 附加: string[]): string[] => {
    if (!转手机) return [];
    return Object.entries(r.字段).flatMap(([h, raw]) => {
      const v = (raw ?? "").trim();
      if (!v || 列[h] !== 进备注 || !是WA列(h)) return [];
      const i = 附加.indexOf(`${h}：${v}`);
      if (i >= 0) 附加.splice(i, 1);
      return 收WA(r, v, 附加);
    });
  };
  const 比号 = (v: string) => 归档号键(v) || 号键(v);
  /** WhatsApp 认出的号并进电话：电话空着就用第一个；和电话同一个号的不重复，别的留在 另 */
  const 并WA号 = (phone: string, 们: readonly string[]): { phone: string; 另: string[] } => {
    const 见 = new Set(phone ? [比号(phone)] : []);
    const 新 = 们.filter((x) => !见.has(比号(x)) && !!见.add(比号(x)));
    return phone ? { phone, 另: 新 } : { phone: 新[0] ?? "", 另: 新.slice(1) };
  };

  /** 微信格（T-1042）：中间的空格、不可见字符去掉；收拾不好的照写原文、报告里说一句 */
  const 清微信格 = (r: Parameters<typeof 出问题>[0], v: string | null): string | null => {
    if (!v) return v;
    const 清 = 清微信(v);
    if (清.空格错) 出问题(r, "提醒", "格式不对", `${清.空格错}（本次照原文写进微信格）`);
    return 清.值 || null;
  };

  /** 字段本来有值就留着，电话格里认出的同类值放进备注；本来空着就用认出的 */
  const 补格 = (已有: string | undefined, 认出: string | undefined, 标签: string, 附加: string[]): string | null => {
    if (!认出) return 已有 ?? null;
    if (!已有) return 认出;
    if (已有 !== 认出) 附加.push(`${标签}：${认出}`);
    return 已有;
  };

  /** 规则认不出的格子：查 m.格式（AI 清洗补认的 / 人在报告里改的），照规则再认一遍才用 */
  const 查格式 = (类: 格式类, v: string): string | null => {
    const t = m.格式?.[类]?.[v];
    return typeof t === "string" ? 校验格式(类, t) : null;
  };
  const 补日期 = (类: "日期" | "时间", v: string): Date | null => {
    const t = 查格式(类, v);
    return t ? (类 === "日期" ? 认日期(t) : 认时间(t)) : null;
  };

  /**
   * 项目的需求描述 / 合同金额 / 定金金额（迁移 097）。项目模式才落这几格，否则原样进备注。
   * 和客户新几格一样逐格留空：原表这一格空着就不带这个键（apply 只补的格，不算原系统清空）。
   * 金额带的币种：币种列 → 金额字里的记号（$ / US$ / USD 算美元，元 / ¥ / RMB 算人民币）→ 默认人民币；币种列认不出就按后两步定的写，提醒一笔、原样进备注；
   * 币种列和字里记号对不上照币种列写，提醒一笔、原文进备注；记号之间对不上、或记号认不出又没币种列可依，金额不写、原样进备注
   */
  const 项目成交钱格 = (r: 原始记录, v: Record<string, string>, 项目: boolean, 附加: string[]): 待写["值"] => {
    const 出: 待写["值"] = {};
    if (!项目) {
      for (const k of 成交钱列) if (v[k]) 附加.push(`${字段中文[k]}：${v[k]}`);
      return 出;
    }
    if (v.dealDemand) {
      const 字 = [...v.dealDemand.trim()];
      if (字.length > 成交需求上限) {
        出问题(r, "提醒", "格式不对", `需求描述超过 ${成交需求上限} 字，截到 ${成交需求上限} 字，全文放进了备注`);
        附加.push(`需求描述：${字.join("")}`);
      }
      出.dealDemand = 字.slice(0, 成交需求上限).join("");
    }
    for (const [金额键, 币种键] of [["contractAmount", "contractCurrency"], ["depositAmount", "depositCurrency"]] as const) {
      const 名 = 字段中文[金额键];
      const 原 = v[金额键];
      if (!原) {
        if (v[币种键]) 附加.push(`${字段中文[币种键]}：${v[币种键]}`);
        continue;
      }
      const 补 = 查格式("金额", 原);
      const a = 认金额(原) ?? (补 === null ? null : Number(补));
      if (a === null || !Number.isFinite(a) || a < 0) {
        附加.push(`${名}：${原}${v[币种键] ? ` ${v[币种键]}` : ""}`);
        出问题(r, "提醒", "格式不对", `${名}「${原}」认不出，没写，原样放进了备注`);
        continue;
      }
      /*
        金额字里带的货币记号认得出就用它（认金额会把记号去掉）。扫整串记号（括号、后缀里的也算，审查 11-20 第三轮）、不要求整串认得出（第二轮）：
        金额靠 AI 清洗 / 模拟清洗补认回来的（「约5000USD」「五千元」）也照记号定币种，不落成默认人民币。
        记号对不上（「$5000元」「约3.6万元(5000美元)」）不挑一个；写了别的币种记号（「HK$」「EUR」「韩元」）又没有币种列，不猜——都不写、原样进备注
      */
      const 记 = 金额字记号(原);
      if (记.类 === "矛盾") {
        附加.push(`${名}：${原}${v[币种键] ? ` ${v[币种键]}` : ""}`);
        出问题(r, "提醒", "格式不对", `${名}「${原}」写的币种对不上（${记.记号.join(" / ")}），没写，原样放进了备注`);
        continue;
      }
      let 币: string | null = 记.类 === "币" ? 记.币 : 记.类 === "无" ? 默认币种 : null;
      if (v[币种键]) {
        const c = 认币种(v[币种键]);
        if (c) {
          // 币种列和字里记号对不上（「$5000」配人民币、「5000元」配美元）：照币种列存，但出声、原文进备注（审查 11-20 第三轮）
          if (记.类 === "币" && !记.可为.includes(c)) {
            附加.push(`${名}：${原} ${v[币种键]}`);
            出问题(r, "提醒", "格式不对", `${名}「${原}」写的是${币种名(记.币)}，${字段中文[币种键]}是${币种名(c)}，按${币种名(c)}写，原文放进了备注`);
          }
          币 = c;
        } else if (币 !== null) {
          附加.push(`${字段中文[币种键]}：${v[币种键]}`);
          出问题(r, "提醒", "格式不对", `${字段中文[币种键]}「${v[币种键]}」认不出，按 ${币} 写，原样放进了备注`);
        }
      }
      if (币 === null) {
        const 记号 = 记.类 === "不认得" ? 记.记号 : "";
        附加.push(`${名}：${原}${v[币种键] ? ` ${v[币种键]}` : ""}`);
        出问题(r, "提醒", "格式不对", `${名}「${原}」带的币种记号「${记号}」认不出${v[币种键] ? `、${字段中文[币种键]}「${v[币种键]}」也认不出` : ""}，没写，原样放进了备注`);
        continue;
      }
      出[金额键] = a;
      出[币种键] = 币;
    }
    return 出;
  };

  /** m.同一家 认作同一家的：后一家名键 → 前一家名键们 */
  const 同家前 = new Map<string, string[]>();
  for (const [k, 是] of Object.entries(m.同一家 ?? {})) {
    const i = k.indexOf("|");
    if (!是 || i < 0) continue;
    const [前, 后] = [k.slice(0, i), k.slice(i + 1)];
    同家前.set(后, [...(同家前.get(后) ?? []), 前]);
  }
  const 找同家 = (nk: string): 待写 | undefined => {
    for (const 前 of 同家前.get(nk) ?? []) {
      const ids = 批客户名.get(前) ?? [];
      if (ids.length !== 1) continue;
      let w = 批客户.get(ids[0]);
      while (w?.并入) w = 批客户.get(w.并入);
      if (w) return w;
    }
    return undefined;
  };

  const 对值 = (r: 原始记录, 名: keyof 映射["值"], v: string | undefined, 默认: string, 叫法: string): string => {
    if (!v) return 默认;
    const hit = m.值[名][v];
    if (hit) return hit;
    // 跟进类型存的是英文代码，给人看的提示换成中文（11-03 完成度 D7-6）
    出问题(r, "提醒", 名 === "阶段" ? "阶段对不上" : "值对不上", `${叫法}「${v}」对不上，先按「${值说法(名, 默认)}」写`);
    return 默认;
  };

  /** 客户状态：和字典里启用的某一项一字不差才落；对不上原样进备注，提醒一笔（不猜、不落默认值） */
  const 认字典 = (r: 原始记录, v: string | undefined, 附加: string[], 叫法: string, 选项: readonly string[] | undefined): string | null => {
    const t = v?.trim();
    if (!t) return null;
    if (选项?.includes(t)) return t;
    附加.push(`${叫法}：${t}`);
    出问题(r, "提醒", "值对不上", `${叫法}「${t}」不在我们的${叫法}选项里，原样放进了备注`);
    return null;
  };

  /**
   * 客户类型：空着的留空（11-11 起不再落「暂不确认」）；先过对照表，对成留空的（一般客户、意向客户、成交客户、新客户）也留空、不进备注、不逐行记问题
   * （试跑在 report.ts 按原词汇总一句）；对上的（还启用着）就落；其余照 认字典，原值进备注
   */
  const 认客户类型 = (r: 原始记录, v: string | undefined, 附加: string[]): string | null => {
    if (!v?.trim()) return null;
    const 对 = 对客户类型(v);
    if (对 === 客户类型留空) return null;
    if (对 && 本地.客户类型?.includes(对)) return 对;
    return 认字典(r, v, 附加, "客户类型", 本地.客户类型);
  };

  /**
   * 联系人号码查重：每格算查重键，先比本批前面的（报一次就够），再比我们这边已有的（以前导过、落到同一位的不算）。
   * 只提醒不拦：照写，说清撞了谁
   */
  const 查联系人号 = (r: 原始记录, 值: 待写["值"], 自己?: string) => {
    for (const [格, kind, 叫法] of 联系人查重格) {
      const v = 值[格];
      const 键 = typeof v === "string" ? 联系人号查重键(kind, v) : "";
      if (!键) continue;
      const k = `${kind}|${键}`;
      const 前 = 批联系人号.get(k);
      if (前) 出问题(r, "提醒", "号码重复", `${叫法} ${v} 和本批${前.行号 ? `第 ${前.行号} 行` : `「${前.外部ID}」`}的联系人一样，照写两位，请人看是不是同一个人`);
      else 批联系人号.set(k, r);
      const 撞 = (本地.联系人号?.get(k) ?? []).filter((x) => x.id !== 自己);
      if (!撞.length) continue;
      const 头 = 撞[0];
      问题们.push({
        级别: "提醒", 类别: "号码重复", 实体: r.实体, 外部ID: r.外部ID, 行号: r.行号, 出处: r.出处,
        说明: `${叫法} ${v} 已经记在联系人「${头.name}」（${头.customerName}）身上${撞.length > 1 ? `等 ${撞.length} 位` : ""}，照写、不合并；是不是同一个人请导完点进去核对`,
        链接: 撞.slice(0, 3).map((x) => ({ 名: `${x.name}（${x.customerName}）`, 客户Id: x.customerId })),
      });
    }
  };

  const 缺必填 = (r: 原始记录, s: 标准): boolean => {
    const 缺 = 必填[r.实体].filter((f) => !s.值[f]);
    if (缺.length) {
      出问题(r, "跳过", "缺必填", `没有${缺.map((f) => 字段中文[f] ?? f).join("、")}，这一条不导`);
      return true;
    }
    // 客户全称可以空（P-抬头-16），但表里没有原系统 ID 列（ID 是按名称、电话算的）、全称和号码又都空着：认不出是哪家、子表也挂不上，不导
    if (r.实体 === "customer" && r.外部ID.startsWith("h:") && !s.值.name && !认人格.some((f) => s.值[f])) {
      出问题(r, "跳过", "缺必填", "没有客户全称，也没有电话 / 座机 / WhatsApp / 微信 / 邮箱，表里又没有原系统 ID 列，认不出是哪家客户，这一条不导");
      return true;
    }
    return false;
  };

  /** 挂客户：所属客户 ID → 本批 / 以前导过的；再按客户名 → 本批唯一 / 我们这边唯一 */
  const 找客户 = (r: 原始记录, s: 标准): 待写["父客户"] | null => {
    const ref = s.值.customerRef;
    if (ref) {
      const 批 = 批客户.get(ref);
      if (批) return { 外部ID: 批.并入 ?? 批.外部ID };
      const 本 = 本地.引用.get(`customer|${ref}`);
      if (本) return { 本地ID: 本 };
    }
    const 名 = s.值.customerName;
    if (名) {
      const 批 = 批客户名.get(名键(名)) ?? [];
      if (批.length === 1) return { 外部ID: 批[0] };
      if (批.length > 1) {
        出问题(r, "跳过", "客户不唯一", `这批数据里叫「${名}」的客户有 ${批.length} 个，分不出挂哪个；请补「所属客户 ID」列`);
        return null;
      }
      const 本 = 本地.客户名.get(名键(名)) ?? [];
      if (本.length === 1) return { 本地ID: 本[0] };
      if (本.length > 1) {
        出问题(r, "跳过", "客户不唯一", `我们这边叫「${名}」的客户有 ${本.length} 个，分不出挂哪个`);
        return null;
      }
    }
    if ((ref && 被拦客户.has(`id|${ref}`)) || (名 && 被拦客户.has(`名|${名键(名)}`))) {
      出问题(r, "跳过", "负责人暂停接收", `所属客户「${名 || ref}」的负责人暂停接收，客户这一条没导，所以这一条也不导；请先改对照里的负责人再重新试跑`);
      return null;
    }
    // 只给了客户名称、按名称挂不上（P-抬头-16）：没有全称的客户只能按所属客户 ID 挂，单独一类、报告里逐行列出
    if (名 && !ref) 出问题(r, "跳过", "按名称挂不上", `找不到叫「${名}」的客户（没有全称的客户只能按所属客户 ID 挂），这一条不导`);
    else 出问题(r, "跳过", "找不到客户", ref || 名 ? `找不到所属客户「${名 || ref}」，这一条不导` : "没有所属客户，这一条不导");
    return null;
  };

  const 定指纹 = (w: 待写) => {
    w.指纹 = 指纹([w.值, w.父客户 ?? null, w.父商机 ?? null, w.并入 ?? null, ...(w.另号?.length ? [w.另号] : [])]);
    if (w.目标?.方式 === "对照" && 本地.指纹?.get(`${w.实体}|${w.外部ID}`) === w.指纹) w.没变 = true;
    else delete w.没变;
  };

  const 收 = (r: 原始记录, 值: 待写["值"], 附: Partial<待写> = {}): 待写 => {
    const w: 待写 = { 实体: r.实体, 外部ID: r.外部ID, 值, 指纹: "", 原始: r.字段, 行号: r.行号, 出处: r.出处, ...附 };
    定指纹(w);
    待写们.push(w);
    return w;
  };

  /** 分配方式：和字典里启用的某一项一字不差才落；对不上原样进备注，提醒一笔（同 认字典） */
  const 认分配方式 = (r: 原始记录, v: string | undefined, 附加: string[]): string | null => {
    const t = v?.trim();
    if (!t) return null;
    if (本地.分配方式?.includes(t)) return t;
    // 老导入文件 / 老系统写的是旧三值（自持 / 非自持 / 公海领取 / 出公海归您（含他人分配））：按 T-0304 映射表转成五值，目标启用着才落。
    // 注意：导入时「非自持」一律 → 指定分配（同系统自动写：市场交给销售记指定分配），不像数据迁移脚本那样「跟项目」——导入行手里没有已落库的
    // 项目 assignMode 可跟（项目与客户同批进来、各自按表里写的来源填），逐客户去猜项目口径会让同一份表导两次结果不稳；迁移面对的是已有库存量，才跟项目
    const 转 = 旧分配方式转五值[t];
    if (转 && 本地.分配方式?.includes(转)) return 转;
    附加.push(`分配方式：${t}`);
    出问题(r, "提醒", "值对不上", `分配方式「${t}」不在我们的分配方式选项里，原样放进了备注`);
    return null;
  };

  /** 来源对渠道：原文或格式认过的写法和某个渠道的名字对上就挂上（只补空，写的时候再看）；对不上的原样进备注、提醒一笔，不中断 */
  const 认渠道 = (r: 原始记录, 原: string | undefined, 认过: string | null, 附加: string[]): string | null => {
    const t = 原?.trim();
    if (!t || !本地.渠道) return null;
    const hit = 本地.渠道.get(名键(t)) ?? (认过 ? 本地.渠道.get(名键(认过)) : undefined);
    if (hit) return hit;
    附加.push(`来源：${t}`);
    出问题(r, "提醒", "值对不上", `来源「${t}」对不上我们的渠道，没挂渠道，原样放进了备注`);
    return null;
  };

  /** 客户的简称 / 地址 / 分配方式：认出来的放进 新格，认不出的进备注 + 提醒 */
  const 客户新格 = (r: 原始记录, v: Record<string, string | undefined>, 附加: string[]): 新格 => {
    const o: 新格 = {};
    const 简称 = v.shortName?.trim();
    if (简称) {
      o.shortName = 简称.slice(0, 简称上限);
      if (简称.length > 简称上限) {
        附加.push(`客户简称：${简称}`);
        出问题(r, "提醒", "格式不对", `客户简称超过 ${简称上限} 个字，截到前 ${简称上限} 个字，原文放进了备注`);
      }
    }
    // 「国家 / 地区」列（country）在没有「地址国家」列时就是客户地址的国家（审核 11-18 P0-1，见 国家列落地址）；老外贸档案那格照旧另写
    const 列国 = v.addrCountry?.trim() ? null : 国家列落地址(v.country, v.country ? 查格式("国家", v.country) : null);
    const 地址原 = {
      addrCountry: v.addrCountry?.trim() ? v.addrCountry : (列国?.addrCountry ?? undefined),
      addrProvince: v.addrProvince?.trim() ? v.addrProvince : (列国?.addrProvince ?? undefined),
      addrCity: v.addrCity?.trim() ? v.addrCity : (列国?.addrCity ?? undefined),
      addrDistrict: v.addrDistrict,
    };
    if (Object.values(地址原).some((x) => x?.trim())) {
      const 原文 = (["addrCountry", "addrProvince", "addrCity", "addrDistrict"] as const).map((k) => 地址原[k]?.trim()).filter(Boolean).join(" ");
      // 没写国家、只写了省 / 市 / 区县：认得出是国内（含港澳台）才补「中国」落地址；认不出（「洛杉矶」「Torino」）不落、不补国家，
      // 原样进备注（同 AI 新线索卡，cn-place.ts 没国家认得出；审核 11-18 P0-1）
      const 没国家认不出 = !地址原.addrCountry?.trim() && !没国家认得出(地址原.addrProvince, 地址原.addrCity, 地址原.addrDistrict);
      const 地 = 没国家认不出 ? null : 规整地址(地址原);
      if (!地) {
        附加.push(`地址：${原文}`);
        出问题(r, "提醒", "值对不上", `地址「${原文}」没写国家，认不出是国内哪里，没落客户地址（不补「中国」），原样放进了备注；表里加一列「国家」再导就能落上`);
      } else if (!地.ok) {
        附加.push(`地址：${原文}`);
        出问题(r, "提醒", "格式不对", `地址认不出（${地.error}），原样放进了备注`);
      } else {
        for (const [k, x] of Object.entries(地.值)) if (x) o[k] = x;
        // 国外的省 / 区县不存（只记国家 + 城市）：丢掉的那几格进备注，一格不丢
        const 丢 = (["addrProvince", "addrDistrict"] as const).filter((k) => 地址原[k]?.trim() && !地.值[k]);
        if (丢.length) 附加.push(...丢.map((k) => `${字段中文[k]}：${地址原[k]!.trim()}`));
      }
    }
    const 分配 = 认分配方式(r, v.assignWay, 附加);
    if (分配) o.assignWay = 分配;
    const 档位原 = v.archiveTier?.trim();
    if (档位原) {
      const 档位 = 认归档档位(档位原);
      if (档位) o.archiveTier = 档位;
      else {
        附加.push(`归档档位：${档位原}`);
        出问题(r, "提醒", "格式不对", `归档档位「${档位原}」认不出（只认 A1 / A2 / B / C / D / E），没落档位，原样放进了备注`);
      }
    }
    return o;
  };

  /** 联系人的性别 / 生日 / 爱好 / 地址：认出来的放进 新格，认不出的进备注 + 提醒 */
  const 联系人新格 = (r: 原始记录, v: Record<string, string | undefined>, 附加: string[]): 新格 => {
    const o: 新格 = {};
    const 性别 = v.gender?.trim();
    if (性别) {
      const 认 = /^(男|男性|先生|m|male)$/i.test(性别) ? "男" : /^(女|女性|女士|f|female)$/i.test(性别) ? "女" : null;
      if (认 && (性别们 as readonly string[]).includes(认)) o.gender = 认;
      else {
        附加.push(`性别：${性别}`);
        出问题(r, "提醒", "值对不上", `性别「${性别}」认不出（只认男 / 女），原样放进了备注`);
      }
    }
    const 生日原 = v.birthday?.trim();
    if (生日原) {
      let 生日 = 认生日(生日原);
      if (生日 === undefined) {
        const d = 认日期(生日原);
        if (d) 生日 = 认生日(businessDayjs(d).format("YYYY-MM-DD"));
      }
      if (生日) o.birthday = 生日;
      else {
        附加.push(`生日：${生日原}`);
        出问题(r, "提醒", "格式不对", `生日「${生日原}」认不出日期，原样放进了备注`);
      }
    }
    for (const [k, 上限, 名] of [["hobby", 爱好上限, "爱好"], ["address", 联系人地址上限, "联系人地址"]] as const) {
      const t = v[k]?.trim();
      if (!t) continue;
      o[k] = t.slice(0, 上限);
      if (t.length > 上限) {
        附加.push(`${名}：${t}`);
        出问题(r, "提醒", "格式不对", `${名}超过 ${上限} 个字，截到前 ${上限} 个字，原文放进了备注`);
      }
    }
    return o;
  };

  /** 客户后来补上了全称（同一家并进来的那条带了名字）：撤掉先前记的「没有全称」 */
  const 撤没有全称 = (w: 待写) => {
    const i = 问题们.findIndex((q) => q.实体 === "customer" && q.外部ID === w.外部ID && q.类别 === "没有全称");
    if (i >= 0) 问题们.splice(i, 1);
  };

  /** 客户并进前一条：前一条空着的格子拿后一条的补上，名字不同记「又名」、号不同记「另一个电话」、后一条的备注也拼过去，再重算前一条的指纹 */
  const 带过去 = (主: 待写, 后: 待写) => {
    const [a, b] = [主.值, 后.值];
    const 段: string[] = [];
    // 全称可以空（P-抬头-16）：前一条没有全称的拿后一条的补上（这时「没有全称」那条提醒撤掉）；后一条没有全称的不记「又名」
    const [名a, 名b] = [名键(String(a.name ?? "")), 名键(String(b.name ?? ""))];
    if (!名a && 名b) {
      a.name = b.name;
      撤没有全称(主);
    } else if (名b && 名b !== 名a) 段.push(`又名：${b.name}`);
    // 以前 custStatus 那行插在电话的 if / else 中间，把「另一个电话」吞了（P8 修）
    if (b.phone && !a.phone) a.phone = b.phone;
    else if (b.phone && 号键(String(b.phone)) !== 号键(String(a.phone))) 段.push(`另一个电话：${b.phone}`);
    const 另 = [...(主.另号 ?? []), ...(后.另号 ?? [])];
    if (另.length) {
      const 并 = 并WA号(String(a.phone ?? ""), 另);
      a.phone = 并.phone;
      主.另号 = 并.另;
    }
    if (b.custStatus && !a.custStatus) a.custStatus = b.custStatus;
    else if (b.custStatus && a.custStatus !== b.custStatus) 段.push(`客户状态：${b.custStatus}`);
    // 没定的（空、老库落过的「暂不确认」）当空的看：后一条有真类型就换上，后一条没定的不进备注
    const 未定 = (v: unknown) => !v || 客户类型未定(v);
    if (!未定(b.customerType) && 未定(a.customerType)) a.customerType = b.customerType;
    else if (b.customerType && !a.customerType) a.customerType = b.customerType;
    else if (!未定(b.customerType) && a.customerType !== b.customerType) 段.push(`客户类型：${b.customerType}`);
    if (b.channelId && !a.channelId) a.channelId = b.channelId;
    for (const k of [...客户附加列, ...客户新列]) {
      if (b[k] == null || b[k] === "") continue;
      if (a[k] == null || a[k] === "") a[k] = b[k];
      else if (a[k] !== b[k]) 段.push(`${字段中文[k] ?? k}：${b[k]}`);
    }
    if (b.remark) 段.push(String(b.remark));
    const 已有 = String(a.remark ?? "");
    a.remark = 拼备注(a.remark == null ? null : String(a.remark), ...段.filter((x) => !已有.includes(x)));
    定指纹(主);
  };

  /** 联系人、线索的电话：企业版连 WhatsApp 列的号一起认 */
  const 认带WA的电话 = (r: 原始记录, v: string | undefined, 列: Record<string, string>, 附加: string[]): 号 => {
    const 号 = 认电话(r, v, 附加);
    if (!转手机) return 号;
    const { whatsapp, ...余 } = 号;
    const 并 = 并WA号(号.phone, [...收WA(r, whatsapp, 附加), ...收没对上的WA(r, 列, 附加)]);
    return { ...余, phone: 并.phone, 另: [...号.另, ...并.另] };
  };

  for (const e of 实体顺序) {
    const 列 = m.列[e] ?? {};
    const 见过ID = new Map<string, 原始记录>();
    /** 客户本批去重：号键 → 第一条；公司名键 → 第一条 */
    const 同号 = new Map<string, 待写>();
    const 像名 = new Map<string, 原始记录>();

    for (const r of 按类[e]) {
      const 先前 = 见过ID.get(r.外部ID);
      if (先前) {
        const 哪行 = 先前.行号 ? `第 ${先前.行号} 行` : "前面一条";
        if (r.外部ID.startsWith("h:")) {
          // 表里没有 ID 列，ID 是按名称、电话这些算的：名称没认出时每行算出来都一样，真因是缺必填
          if (缺必填(r, 拆(r, 列))) continue;
          出问题(r, "跳过", "ID 重复", `和${哪行}一模一样（表里没有原系统 ID 列，按名称、电话这些认），只导前一条`);
        } else 出问题(r, "跳过", "ID 重复", `原系统 ID「${r.外部ID}」和${哪行}重复，只导前一条`);
        continue;
      }
      见过ID.set(r.外部ID, r);
      const s = 拆(r, 列);
      if (缺必填(r, s)) continue;
      const 附加 = [...s.附加];
      见用户名 = 见坏号 = false;
      const 对照 = 本地.引用.get(`${e}|${r.外部ID}`);
      const 目标: 待写["目标"] = 对照 ? { 本地ID: 对照, 方式: "对照" } : undefined;

      if (e === "customer") {
        const 起 = 问题们.length;
        // 座机（M-导入-24）：电话那格空着就当电话认；有电话就进备注
        // 占位假号（M-导入-36）：座机、WhatsApp 那格是占位号的丢掉，不写、不查重
        const 座机原 = 去账号名(r, s.值.landline?.trim()), WA原 = 转手机 ? undefined : 去账号名(r, s.值.whatsapp);
        const WA号 = 转手机 ? [...收WA(r, s.值.whatsapp, 附加), ...收没对上的WA(r, 列, 附加)] : [];
        const 座机 = 座机原 && !丢占位(r, 座机原, "座机") ? 座机原 : undefined;
        const 原WhatsApp = WA原 && !丢占位(r, WA原, "WhatsApp") && !是用户名(r, WA原) ? WA原 : undefined;
        const 号 = 认电话(r, s.值.phone || 座机, 附加, 归档导入 && !!s.值.phone);
        if (座机 && s.值.phone) 附加.push(`座机：${座机}`);
        if (转手机 && 号.whatsapp) WA号.push(...收WA(r, 号.whatsapp, 附加));
        const 并 = 并WA号(号.phone, WA号);
        const phone = 并.phone;
        附加.push(...号.另.map((x) => `另一个电话：${x}`));
        // 级别那格空着、原表客户类型写的是意向客户 → B 级（10-30 对方给的对照）
        const level = s.值.level ? 认等级(s.值.level) : (客户类型等级(s.值.customerType) ?? null);
        if (s.值.level && !level) 附加.push(`客户等级：${s.值.level}`);
        const email = 补格(s.值.email, 号.email, "邮箱", 附加);
        const wechat = 清微信格(r, 补格(s.值.wechat, 号.wechat, "微信", 附加));
        const whatsapp = 转手机 ? null : 补格(原WhatsApp, 号.whatsapp, "WhatsApp", 附加);
        const custStatus = 认字典(r, s.值.custStatus, 附加, "客户状态", 本地.客户状态);
        const customerType = 认客户类型(r, s.值.customerType, 附加);
        const source = s.值.source ? (查格式("来源", s.值.source) ?? s.值.source) : null;
        const channelId = 认渠道(r, s.值.source, source, 附加);
        const 新 = 客户新格(r, s.值, 附加);
        // 全称空着不带这一格（P-抬头-16）：新建落空串，以前导过的不拿空值清掉我们这边的全称（apply.ts 三方比对跳过）
        // 只有空白 / 零宽字符的当没填（和 saveCustomer 同一条 hasVisibleText）：不进名键、不算同名
        const 全称 = hasVisibleText(s.值.name) ? s.值.name : "";
        const 值: 待写["值"] = {
          ...(全称 ? { name: 全称 } : {}),
          phone,
          salesOwnerId: 负责人(r, s.值.owner),
          followStatus: 对值(r, "跟进状态", s.值.followStatus, "待跟进", "跟进状态"),
          // 没认出就不带这一格：以前导过的照三方比对，不会因为这次没给就把我们这边的客户状态清掉
          ...(custStatus ? { custStatus } : {}),
          ...(customerType ? { customerType } : {}),
          remark: 拼备注(s.值.remark, ...附加),
          email,
          wechat,
          // 企业版号码进手机号、用户名不写：那格有东西就不带这一格，以前导过的不拿空值清掉我们这边的
          ...(转手机 && (s.值.whatsapp || 号.whatsapp) ? {} : { whatsapp }),
          country: s.值.country ? (查格式("国家", s.值.country) ?? s.值.country) : null,
          source,
          level,
          website: s.值.website ?? null,
          // 对上渠道才带 channelId（写的时候只补空、归属没定的才挂）；新几格也是认出来才带
          ...(channelId ? { channelId } : {}),
          ...新,
        };
        if (!目标 && 被拦负责人(r, String(值.salesOwnerId ?? ""), 起)) {
          被拦客户.add(`id|${r.外部ID}`);
          if (全称) 被拦客户.add(`名|${名键(全称)}`);
          continue;
        } // 以前导过的（目标）是更新，不算新增，不拦
        // 没导过的撞了我们这边的客户（号或名），整条不导（M-导入-24 / 29）
        if (!目标) {
          const 论 = 查已有客户(本地, 全称, [phone, ...并.另, ...号.另, whatsapp, 座机]);
          if (论 && "撞" in 论) {
            问题们.splice(起);
            出问题(r, "跳过", "重名", `${论.撞}，这一条不导${论.依据 ? `（${论.依据}）` : ""}`);
            continue;
          }
          // 在用的没撞、号码撞上回收站里的（P-删-08，同客户页旧导入抽屉 #194）：不导，提示去捞回
          const 回收站撞 = 撞回收站(本地, [phone, ...并.另, ...号.另, whatsapp, 座机]);
          if (回收站撞) {
            问题们.splice(起);
            出问题(r, "跳过", "号码重复", 回收站撞号话(回收站撞));
            continue;
          }
          if (论) 出问题(r, "提醒", "同名不同号放行", 论.放行);
        }
        const 我键 = 行号键们([phone, ...并.另, ...号.另, whatsapp, 座机]);
        const 记号键 = (外部ID: string) => {
          const a = 批号键.get(外部ID);
          if (a) for (const k of 我键) a.add(k);
          else 批号键.set(外部ID, new Set(我键));
        };
        // 同号：并进前一条（外部 ID 不同，原系统里重复建了）。和我们这边「一个号一位客户」的查重一个口径，名字不同也并，提醒人看
        const 键们 = [phone, ...并.另].filter(Boolean).map(号键);
        const 前 = 键们.map((k) => 同号.get(k)).find((x) => !!x);
        const 记同号 = (w: 待写) => { for (const k of 键们) if (!同号.has(k)) 同号.set(k, w); };
        const 附号: Partial<待写> = 并.另.length ? { 另号: 并.另 } : {};
        if (前) {
          const 哪条 = 前.行号 ? `第 ${前.行号} 行` : `「${前.外部ID}」`;
          出问题(
            r,
            "提醒",
            "重名",
            !全称 || !前.值.name
              ? `和${哪条}${前.值.name ? `「${前.值.name}」` : ""}同号（${!全称 ? "这一条" : "那一条"}没有全称），认作同一家，合成一条`
              : 名键(String(前.值.name)) === 名键(全称)
                ? `和${哪条}同名同号，认作同一家，合成一条`
                : `和${哪条}「${前.值.name}」同号、名字不同，按同一家合成一条，请人看一眼`,
          );
          const w = 收(r, 值, { 并入: 前.外部ID, 目标, ...附号 });
          带过去(前, w);
          记同号(前);
          批客户.set(r.外部ID, w);
          记号键(前.外部ID);
          continue;
        }
        // AI 清洗 / 人在报告里认作同一家（名字很像、号不同）：也并进前一家
        const 同家 = 全称 ? 找同家(名键(全称)) : undefined;
        if (同家) {
          出问题(r, "提醒", "重名", `和${同家.行号 ? `第 ${同家.行号} 行` : `「${同家.外部ID}」`}「${同家.值.name}」认作同一家（AI 清洗或报告里定的），合成一条，请人看一眼`);
          const w = 收(r, 值, { 并入: 同家.外部ID, 目标, ...附号 });
          带过去(同家, w);
          批客户.set(r.外部ID, w);
          记同号(同家);
          记号键(同家.外部ID);
          continue;
        }
        // 本批里同名（名键一样）、前面那条已经收下的：和我们这边已有客户一个口径——两边都有有效号键且没一个相同才放行，
        // 任一边没号、或有号相同（WhatsApp / 座机 / 另一个号撞上，电话那格同号的上面已经并了）→ 这一条不导
        const nk = 名键(全称);
        let 本批放行 = false;
        // 没有全称的不比名字（P-抬头-17：查重只用结构化字段，空名不算同名），只看号（上面已经并过）
        if (!目标 && nk) {
          const 同名前们 = (批客户名.get(nk) ?? []).map((id) => 批客户.get(id)).filter((x): x is 待写 => !!x);
          const 哪行 = (x: 待写) => (x.行号 ? `第 ${x.行号} 行` : `「${x.外部ID}」`);
          const 算重复 = 同名前们.find((前) => {
            const 它的 = 批号键.get(前.外部ID);
            return !我键.size || !它的?.size || [...它的].some((k) => 我键.has(k));
          });
          if (算重复) {
            const 它的 = 批号键.get(算重复.外部ID);
            const 依据 = !我键.size ? "这一条没有 10 位以上的号码可比" : !它的?.size ? "那一条没有 10 位以上的号码可比" : "号码也相同";
            问题们.splice(起);
            出问题(r, "跳过", "重名", `和${哪行(算重复)}「${算重复.值.name}」同名，${依据}，按重复算，这一条不导`);
            continue;
          }
          if (同名前们.length) {
            本批放行 = true;
            出问题(r, "提醒", "同名不同号放行", `和${同名前们.map(哪行).join("、")}「${全称}」同名，但两边号码都不同，不算重复，照常导入（同名不同号放行）`);
          }
        }
        // 没导过的撞了我们这边的号或名，上面已经跳过；走到这里的只剩本批里名字很像、号不同的要提醒（同名不同号放行已经记过的不再重复提醒）
        if (!目标) {
          const k = 公司名键(全称);
          const 像 = k ? 像名.get(k) : undefined;
          if (像 && !本批放行) 出问题(r, "提醒", "疑似重名", `和${像.行号 ? `第 ${像.行号} 行` : "前面一条"}名字很像、电话不同，照写两条，请人看一眼`);
          else if (!像 && k) 像名.set(k, r);
        }
        // 没有全称（P-抬头-16）：照导，提醒一笔（报告按类数得出「N 条没有全称」）；以前导过的不提（不动我们这边的全称）
        if (!全称 && !目标) {
          出问题(r, "提醒", "没有全称", `没有客户全称，照常导入（不补名）；这家的联系人、${m.项目 ? "项目" : "商机"}、跟进只能按「所属客户 ID」挂，按客户名称挂不上`);
        }
        const w = 收(r, 值, { 目标, 创建人: 创建人(s.值.creator), ...附号, ...(转手机 && !目标 && !phone ? 缺号() : {}) });
        记同号(w);
        批客户.set(r.外部ID, w);
        记号键(r.外部ID);
        if (nk) 批客户名.set(nk, [...(批客户名.get(nk) ?? []), r.外部ID]);
        continue;
      }

      if (e === "lead") {
        const 号 = 认带WA的电话(r, s.值.phone, 列, 附加);
        附加.push(...号.另.map((x) => `另一个电话：${x}`));
        const email = 补格(s.值.email, 号.email, "邮箱", 附加);
        // E-698：线索带的联系人名同样去渠道词，原名进线索备注
        const 清线索联系人 = 去联系人名渠道词(s.值.contact);
        const 线索联系人 = 清线索联系人.名;
        if (清线索联系人.原文) 附加.push(原名备注(清线索联系人.原文));
        if (号.wechat) 附加.push(`微信：${号.wechat}`);
        if (号.whatsapp) 附加.push(`WhatsApp：${号.whatsapp}`);
        const 线索属主 = 负责人(r, s.值.owner);
        if (!目标 && 被拦负责人(r, 线索属主)) continue;
        收(
          r,
          {
            name: s.值.name,
            contact: 线索联系人 ?? null,
            phone: 号.phone || null,
            email,
            industry: s.值.industry ?? null,
            source: s.值.source ? (查格式("来源", s.值.source) ?? s.值.source) : "其他",
            status: 对值(r, "线索状态", s.值.status, "待跟进", "线索状态"),
            ownerId: 线索属主,
            remark: 拼备注(s.值.remark, ...附加),
          },
          { 目标, ...(转手机 && !目标 && !号.phone && !号.wechat ? 缺号() : {}) },
        );
        continue;
      }

      // 下面三类都要挂客户
      const 父客户 = 找客户(r, s);
      if (!父客户) continue;

      if (e === "contact") {
        const 号 = 认带WA的电话(r, s.值.phone, 列, 附加);
        附加.push(...号.另.map((x) => `另一个电话：${x}`));
        const email = 补格(s.值.email, 号.email, "邮箱", 附加);
        const wechat = 清微信格(r, 补格(s.值.wechat, 号.wechat, "微信", 附加));
        if (号.whatsapp) 附加.push(`WhatsApp：${号.whatsapp}`);
        const 新 = 联系人新格(r, s.值, 附加);
        // E-698：名字里夹带的渠道词（「/ 微信」这类）去掉，原名并进备注；已有数据不动
        const 清名 = 去联系人名渠道词(s.值.name);
        if (清名.原文) 附加.push(原名备注(清名.原文));
        const 值: 待写["值"] = {
          ...新,
          name: 清名.名 ?? null,
          position: s.值.position ?? null,
          phone: 号.phone || null,
          email,
          wechat,
          isPrimary: s.值.isPrimary ? 认是否(s.值.isPrimary) : false,
          remark: 拼备注(s.值.remark, ...附加),
        };
        查联系人号(r, 值, 目标?.本地ID);
        收(r, 值, { 父客户, 目标, 创建人: 创建人(s.值.creator) });
        continue;
      }

      if (e === "opportunity") {
        // 项目模式：stage = 项目节点，status = 结局（没结局 = OPEN）；赢率项目没有，预计成交落项目上（10-27）
        const 项目 = !!m.项目;
        let status: string;
        let stage: string;
        if (项目) {
          const 位 = 对值(r, "阶段", s.值.stage, 第一个节点.node, "当前进程");
          stage = 是结局(位) ? 结局默认节点(位) : 位;
          status = 是结局(位) ? 位 : "OPEN";
          // 原系统另有一列状态说了输单：线索阶段算线索流失，商机阶段算丢单；
          // 订单阶段的统一标成异常状态、停在原节点，不退回商机（10-27 会上定），异常类别导完再补
          if (status === "OPEN" && s.值.status && 认商机状态(s.值.status) === "LOST") {
            const 在 = 节点所在阶段(stage);
            status = 在 === "线索" ? "线索流失" : 在 === "订单" ? "异常状态" : "丢单";
            if (status === "异常状态") 出问题(r, "提醒", "值对不上", `订单阶段「${stage}」写了输单，导成异常状态、停在「${stage}」；异常类别导完到项目里补`);
          }
        } else {
          const 阶段 = 对值(r, "阶段", s.值.stage, OPP_STAGES[0], "商机阶段");
          status = s.值.status ? 认商机状态(s.值.status) : "OPEN";
          stage = 阶段;
          if (阶段 === 输单) {
            status = "LOST";
            stage = OPP_STAGES[0];
          } else if (阶段 === "赢单成交" && status === "OPEN") status = "WON";
          if (status === "WON") stage = "赢单成交";
        }
        let amount = 0;
        if (s.值.amount) {
          const 补 = 查格式("金额", s.值.amount);
          const a = 认金额(s.值.amount) ?? (补 === null ? null : Number(补));
          if (a === null) {
            附加.push(`金额：${s.值.amount}`);
            出问题(r, "提醒", "格式不对", `金额「${s.值.amount}」认不出，先记 0，原样放进了备注`);
          } else amount = a;
        }
        let probability: number | null = 项目 ? null : status === "WON" ? 100 : status === "LOST" ? 0 : (STAGE_PROBABILITY[stage] ?? 10);
        if (项目 && s.值.probability) 附加.push(`赢率：${s.值.probability}`);
        if (!项目 && s.值.probability && status === "OPEN") {
          const p = 认赢率(s.值.probability);
          if (p === null) 出问题(r, "提醒", "格式不对", `赢率「${s.值.probability}」认不出，按阶段给 ${probability}%`);
          else probability = p;
        }
        let expectedDealAt: string | null = null;
        if (s.值.expectedDealAt) {
          const d = 认日期(s.值.expectedDealAt) ?? 补日期("日期", s.值.expectedDealAt);
          if (d) expectedDealAt = d.toISOString();
          else {
            附加.push(`预计成交：${s.值.expectedDealAt}`);
            出问题(r, "提醒", "格式不对", `预计成交日期「${s.值.expectedDealAt}」认不出，原样放进了备注`);
          }
        }
        // 赢单 / 输单要有个历史日期，不然看板会把它算成本月的成交
        const 结了 = 项目 ? `项目「${status}」` : status === "WON" ? "赢单" : "输单";
        let closedAt: string | null = null;
        if (status !== "OPEN") {
          const d = s.值.closedAt ? (认日期(s.值.closedAt) ?? 补日期("日期", s.值.closedAt)) : null;
          if (d) closedAt = d.toISOString();
          else if (s.值.closedAt) {
            附加.push(`结单日期：${s.值.closedAt}`);
            出问题(r, "提醒", "格式不对", `结单日期「${s.值.closedAt}」认不出，原样放进了备注`);
          }
          if (!closedAt) {
            closedAt = expectedDealAt;
            出问题(
              r,
              "提醒",
              "缺日期",
              expectedDealAt
                ? `${结了}没有结单日期，按预计成交日期记`
                : `${结了}没有结单日期，会按导入当天算进看板`,
            );
          }
        }
        const 钱 = 项目成交钱格(r, s.值, 项目, 附加);
        const 商机属主 = 负责人(r, s.值.owner);
        if (!目标 && 被拦负责人(r, 商机属主)) continue;
        const w = 收(
          r,
          {
            name: s.值.name,
            amount,
            stage,
            status,
            probability,
            expectedDealAt,
            closedAt,
            ownerId: 商机属主,
            remark: 拼备注(s.值.remark, ...附加),
            ...钱,
          },
          { 父客户, 目标 },
        );
        批商机.set(r.外部ID, w);
        continue;
      }

      // followup
      let content = s.值.content ?? "";
      const 类型 = 对值(r, "跟进类型", s.值.type, "OTHER", "跟进方式");
      const 类型名 = FOLLOW_TYPES.find((t) => t.value === 类型)?.label ?? "跟进";
      if (!content && !s.值.title) {
        出问题(r, "跳过", "缺必填", "没有跟进内容，这一条不导");
        continue;
      }
      // 标题只从原内容取前 20 字，别把拼进去的「表头：值」带进标题
      const title = s.值.title || content.replace(/\s+/g, " ").trim().slice(0, 20) || 类型名;
      if (!content) content = s.值.title!;
      if (附加.length) content = 拼备注(content, ...附加) ?? "";
      let occurredAt: string | null = null;
      if (s.值.occurredAt) {
        const d = 认时间(s.值.occurredAt) ?? 补日期("时间", s.值.occurredAt);
        if (d) occurredAt = d.toISOString();
        else {
          content = 拼备注(content, `跟进时间：${s.值.occurredAt}`) ?? content;
          出问题(r, "提醒", "格式不对", `跟进时间「${s.值.occurredAt}」认不出，按导入时间记，原样放进了内容`);
        }
      } else 出问题(r, "提醒", "格式不对", "没有跟进时间，按导入时间记");
      // 挂商机：所属商机 ID → 本批 / 以前导过的；商机名 → 同一客户下唯一的
      let 父商机: 待写["父商机"];
      const oref = s.值.opportunityRef;
      const oname = s.值.opportunityName;
      if (oref) {
        if (批商机.has(oref)) 父商机 = { 外部ID: oref };
        else if (本地.引用.has(`opportunity|${oref}`)) 父商机 = { 本地ID: 本地.引用.get(`opportunity|${oref}`)! };
      }
      if (!父商机 && oname) {
        const 同客户 = [...批商机.values()].filter((o) => 同一客户(o.父客户, 父客户) && 名键(String(o.值.name)) === 名键(oname));
        if (同客户.length === 1) 父商机 = { 外部ID: 同客户[0].外部ID };
        else if ("本地ID" in 父客户) {
          const 本 = 本地.商机名.get(`${父客户.本地ID}|${名键(oname)}`) ?? [];
          if (本.length === 1) 父商机 = { 本地ID: 本[0] };
        }
      }
      if (!父商机 && (oref || oname)) 出问题(r, "提醒", "找不到商机", `找不到所属商机「${oname || oref}」，跟进照导，只挂在客户下面`);
      收(
        r,
        {
          type: 类型,
          title,
          content,
          status: s.值.status ? 认跟进记录状态(s.值.status) : "已完成",
          occurredAt,
          ownerId: 负责人(r, s.值.owner),
        },
        { 父客户, 父商机, 目标 },
      );
    }
  }
  // 只有用户名、或号认不出的：并进来的那条、另一张联系人表补上了号，或有微信 / 邮箱的，照旧导；剩下的逐行写明（业务线正式导入前才选，没选时说清选哪条会怎样）
  const 有号的客户 = new Set(待写们.flatMap((w) => (w.实体 === "contact" && w.值.phone && w.父客户 && "外部ID" in w.父客户 ? [w.父客户.外部ID] : [])));
  for (const w of 待写们) {
    if (!w.外贸缺号) continue;
    if (w.值.phone || w.值.wechat || w.值.email || (w.实体 === "customer" && 有号的客户.has(w.外部ID))) delete w.外贸缺号;
    else if (!m.业务线 || m.业务线 === "外贸")
      问题们.push({ 级别: "提醒", 类别: "外贸缺手机号", 实体: w.实体, 外部ID: w.外部ID, 行号: w.行号, 出处: w.出处, 说明: `${外贸缺号话[w.外贸缺号]}${m.业务线 ? "，这一条不导" : "：这批选外贸这一条就不导；选内贸或暂不分配照旧导入，由销售补号"}` });
  }
  return { 待写: 待写们, 问题: 问题们 };
}

function 同一客户(a: 待写["父客户"], b: 待写["父客户"]): boolean {
  if (!a || !b) return false;
  if ("外部ID" in a && "外部ID" in b) return a.外部ID === b.外部ID;
  if ("本地ID" in a && "本地ID" in b) return a.本地ID === b.本地ID;
  return false;
}

/** 报告里按类数一数 */
export function 数一数(结果: 清洗结果): Record<实体, { 待写: number; 新建: number; 更新: number; 没变: number; 并入: number; 跳过: number; 提醒: number }> {
  const out = Object.fromEntries(实体顺序.map((e) => [e, { 待写: 0, 新建: 0, 更新: 0, 没变: 0, 并入: 0, 跳过: 0, 提醒: 0 }])) as ReturnType<typeof 数一数>;
  for (const w of 结果.待写) {
    const c = out[w.实体];
    c.待写++;
    if (w.并入) c.并入++;
    else if (w.没变) c.没变++;
    else if (w.目标) c.更新++;
    else c.新建++;
  }
  for (const p of 结果.问题) out[p.实体][p.级别 === "跳过" ? "跳过" : "提醒"]++;
  return out;
}

