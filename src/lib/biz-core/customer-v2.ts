/**
 * 企业版客户与联系人改版（2026-10-29，定稿 P5：第 22–24、29、30 条，待定 14–17、19）的纯数据和纯函数。
 * 浏览器和服务端都用这一份：别在这里 import 任何服务端模块。读写库的在 customer-v2-db.ts。
 *
 * 能改的口子都在这里（对方定稿再细化时只改这几处）：
 *   企业客户级别 / 企业级别说明 —— S / A / B / C，老的 D 一律当 C（customer-v2-db.ts 的 级别D改C 只做一次）
 *   级别星数 —— 级别显示成几颗星（P13 第 5 条：S 4 星 … C 1 星），列表、客户页、下拉都走 级别显示
 *   国内叫法 —— 地址里算「国内」的国家名：国内选到区县，国外只记国家和城市
 *   附件分类们 —— 联系人附件的两格：名片 / 相册；项目附件分类们 —— 项目附件的四格：合同 / 方案（项目方案，迁移 101 那批）/ 验收报告（M-必填-11）/ 其它
 *   内置号码种类 —— 号码类型字典（contactKind）默认几项分别记成 ContactMethod 的哪种 kind、按什么规矩验
 *   客户页摆法 —— 企业版项目模式下客户页留哪几块（待定 14：蓝留、黄移到项目、红不放）
 * 分配方式、号码类型、客户类型的选项本身在企业版字典（dict-kinds.ts 的 assign / contactKind / custType），设置里能改能加。
 */
import { 验号码, type 号码类型 } from "@/lib/biz-core/contact-format";
import { 号键, 规整手机号 } from "@/lib/phone";
import { 是占位号, 占位号提示 } from "@/lib/placeholder-phone";
import { hasVisibleText } from "@/lib/form-validation";
import { 全角数字转半角 } from "@/lib/fullwidth";
import { 像账号名, 要手机号话 } from "@/lib/at-name";

/** 企业版联系人姓名选填（11-17 员工反馈「联系人姓名不一定知道」）：姓名、联系方式至少一项 */
export const 姓名号码至少一项 = "联系人姓名和联系方式至少填一项";
/**
 * 联系人姓名这一格的问题（没问题 = null）。企业版：姓名没填、但至少有一条联系方式就放行（存空串、显示「—」）；全空拦。
 * 非企业版照旧必填。号们 = 交上来的号码几行的值、老三格，空的不算
 */
export function 联系人姓名问题(企业: boolean, name: unknown, 号们: readonly unknown[]): string | null {
  if (hasVisibleText(name)) return null;
  if (!企业) return "请填写联系人姓名";
  return 号们.some((v) => typeof v === "string" && v.trim()) ? null : 姓名号码至少一项;
}

/** 撞号提示要看的几项（同 contact-dedupe.ts 的 撞到的联系人；这里只取拼话术用到的，免得浏览器端引服务端模块） */
type 撞的那位 = { contactId: string | null; name: string | null; customerId: string | null; 客户本身?: true };

/** 撞到的联系人没填姓名（企业版姓名、号码至少填一项）：黄条链接、撞号提示里不只剩「（NO.xxx）」（3703 实操 #384） */
export const 联系人显名 = (name: string | null | undefined): string => name?.trim() || "未填姓名的联系人";

/**
 * 联系人号码撞了之后「怎么办」那一句（11-20 3703 实操）：按界面上真给得出的动作拼，不再一律写「或把那位挂到本客户」。
 * - 撞的是这位客户自己的联系人（同一家第二位填了一样的总机）：挂过来不成立，说清是哪位、请改号码；
 * - 能挂 = 这个入口摆「挂到本客户」键（客户页上新建、不是受限详情），且撞到的里有看得到的、别家客户的联系人：才提挂过来；
 * - 别的（看不到的、撞的是客户本身的号）：只叫核对后改号码。
 * 这位客户 = 正在给哪位客户存联系人；客户叫法 = 业务配置里客户叫什么
 */
export function 撞号怎么办(撞: readonly 撞的那位[], 这位客户: string | null | undefined, 能挂: boolean, 客户叫法 = "客户"): string {
  const 本家的 = 这位客户 ? 撞.filter((x) => !x.客户本身 && x.contactId && x.customerId === 这位客户) : [];
  const 可挂 = 能挂 && 撞.some((x) => !x.客户本身 && x.contactId && x.customerId && x.customerId !== 这位客户);
  const 本家话 = 本家的.length
    ? `本${客户叫法}已有联系人${本家的[0].name?.trim() ? `「${本家的[0].name.trim()}」` : "（没填姓名）"}用了这个号码`
    : "";
  if (本家的.length && 本家的.length === 撞.length) return `${本家话}，号码全公司唯一，请改号码`;
  const 后 = `号码全公司唯一，不能重复登记：核对后改号码${可挂 ? `，或把那位关联到本${客户叫法}` : ""}`;
  return 本家话 ? `${本家话}；${后}` : 后;
}

/**
 * 联系人号码撞了回收站里的客户（复审 #384）：号码全公司唯一，捞回后号码记在捞回的那位客户身上、这位联系人照样存不下，
 * 所以只说「改号码，或从回收站捞回那位客户」，不说「捞回就能存」。没保存 = 点保存被拦的（失焦先查的还没保存）
 */
export function 回收站话(先查的: boolean): string {
  return `这个号码在回收站里的客户上${先查的 ? "" : "，本次没保存"}。号码全公司唯一：改号码，或从回收站捞回那位客户`;
}

// ---------- 客户级别 ----------

/** 企业版客户级别（定稿 P5 第 23 条）：S 最高。还是存在 CustomerExtra.level 这一列，只换了能选的几档 */
export const 企业客户级别 = ["S", "A", "B", "C"] as const;
export type 企业客户级别 = (typeof 企业客户级别)[number];
export const 企业级别说明: Record<企业客户级别, string> = { S: "S 战略", A: "A 重点", B: "B 常规", C: "C 培育" };

/**
 * 库里存的级别 → 企业版的级别。老的四档（A–D）里 A / B / C 照旧，D 并进 C（定稿：D→C）；S 原样；
 * 小写、带「级」「类」的照 认等级 的口径认；空和认不出的都当没分级（null）
 */
export function 企业级别(v: unknown): 企业客户级别 | null {
  const t = String(v ?? "").trim().toUpperCase().replace(/[级類类\s]/g, "");
  if (t === "D") return "C";
  return (企业客户级别 as readonly string[]).includes(t) ? (t as 企业客户级别) : null;
}

/** 表单交上来的级别：空 = 没分级（null），S/A/B/C 认，别的（含 D）不收（undefined） */
export function 认企业级别(v: unknown): 企业客户级别 | null | undefined {
  if (v == null || String(v).trim() === "") return null;
  const t = String(v).trim().toUpperCase();
  return (企业客户级别 as readonly string[]).includes(t) ? (t as 企业客户级别) : undefined;
}

/**
 * 级别显示：存的是 S / A / B / C。10-31 会议（F-客户-01）去掉星标，界面只显示字母。
 * 级别星数 / 满星 / 亮 / 暗 留着兼容老调用（排序、比较用），界面不再画星；
 * 列表、客户页角标、表单 / 行内改 / 筛选的下拉都读 级别显示、级别选项
 */
export const 级别星数: Record<企业客户级别, number> = { S: 4, A: 3, B: 2, C: 1 };
export const 满星 = 4;
export type 级别显示结果 = { 级: 企业客户级别; 星数: number; 亮: string; 暗: string; 说明: string; 读法: string };
/** 库里存的级别（含老的 D）→ 几颗星；没分级 = null。亮 / 暗是实心星的串（暗的那几颗界面上淡色画，列宽不跟着级别变） */
export function 级别显示(v: unknown): 级别显示结果 | null {
  const 级 = 企业级别(v);
  if (!级) return null;
  const n = 级别星数[级];
  return { 级, 星数: n, 亮: "★".repeat(n), 暗: "★".repeat(满星 - n), 说明: 企业级别说明[级], 读法: 企业级别说明[级] };
}
/** 下拉选项：值是 S / A / B / C，字是「A 重点」（不带星，F-客户-01） */
export function 级别选项(): { value: 企业客户级别; label: string }[] {
  return 企业客户级别.map((级) => ({ value: 级, label: 企业级别说明[级] }));
}

// ---------- 客户地址 ----------

/** 地址里算国内的国家名（待定 17：国内选到区县，国外只选国家和城市） */
export const 国内叫法 = "中国";
const 国内别名 = new Set(["中国", "中国大陆", "china", "cn", "prc"]);
/**
 * 「中国」的别写法：繁体、全称、英文全称（审核 11-18 P2-2：「中國」「中华人民共和国」原来当国外存、省和区县被清掉）。
 * 规整地址 存成「中国」，客户区域（customer-region.ts）也按这一份认大陆
 */
const 也算中国 = /^(中國|中國大陸|中国大陆地区|中華人民共和國|中华人民共和国|大陆|大陸|people'?s\s+republic\s+of\s+china|the\s+people'?s\s+republic\s+of\s+china|mainland\s+china)$/i;
export const 是国内 = (country: string | null | undefined): boolean => {
  const t = String(country ?? "").trim().replace(/\s+/g, " ");
  return 国内别名.has(t.toLowerCase()) || 也算中国.test(t);
};

export type 客户地址 = { addrCountry: string | null; addrProvince: string | null; addrCity: string | null; addrDistrict: string | null };
export const 地址每格上限 = 40;

/**
 * 表单交上来的地址 → 存库的四格。全空 = 没填（四格都是 null）。
 * 只填了省 / 市 / 区县没填国家的当国内；国内的国家统一存「中国」；国外的省、区县存空（只记国家 + 城市）
 */
export function 规整地址(v: Partial<Record<keyof 客户地址, unknown>> | null | undefined): { ok: true; 值: 客户地址 } | { ok: false; error: string } {
  const 格 = (x: unknown) => (typeof x === "string" ? x.trim().replace(/\s+/g, " ") : "") || null;
  let country = 格(v?.addrCountry);
  const province = 格(v?.addrProvince), city = 格(v?.addrCity), district = 格(v?.addrDistrict);
  for (const x of [country, province, city, district]) {
    if (x && x.length > 地址每格上限) return { ok: false, error: `地址每一格最多 ${地址每格上限} 个字` };
  }
  if (!country && (province || city || district)) country = 国内叫法;
  if (!country) return { ok: true, 值: { addrCountry: null, addrProvince: null, addrCity: null, addrDistrict: null } };
  if (是国内(country)) return { ok: true, 值: { addrCountry: 国内叫法, addrProvince: province, addrCity: city, addrDistrict: district } };
  return { ok: true, 值: { addrCountry: country, addrProvince: null, addrCity: city, addrDistrict: null } };
}

/** 客户页上显示的一行地址：国内「广东省 深圳市 南山区」（不再写中国），国外「美国 洛杉矶」；没填 = 空串 */
export function 拼地址(a: Partial<客户地址> | null | undefined): string {
  if (!a) return "";
  const 段 = 是国内(a.addrCountry) || (!a.addrCountry && (a.addrProvince || a.addrDistrict))
    ? [a.addrProvince, a.addrCity, a.addrDistrict]
    : [a.addrCountry, a.addrCity];
  // 直辖市省和市同名（北京市 北京市）只写一遍
  return 段.map((x) => (x ?? "").trim()).filter(Boolean).filter((x, i, 全) => 全.indexOf(x) === i).join(" ");
}

/**
 * 地址五格的叫法（P14 第 7 条，10-29 对方定的说法）：国家地区、省、市、区 / 县级市、客户地址。
 * 前四格是 072 的 addr*，第五格「客户地址」是 091 的 addrDetail（公司详细地址，国内国外都收）
 */
export const 地址叫法 = { addrCountry: "国家地区", addrProvince: "省", addrCity: "市", addrDistrict: "区 / 县级市", addrDetail: "客户地址" } as const;
export const 详细地址上限 = 100;
/** 客户地址（详细地址）一格：去头尾空白、连续空白并一个；空 = null；超长给错 */
export function 规整详细地址(v: unknown): { ok: true; 值: string | null } | { ok: false; error: string } {
  const t = (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "") || null;
  if (t && t.length > 详细地址上限) return { ok: false, error: `${地址叫法.addrDetail}最多 ${详细地址上限} 个字` };
  return { ok: true, 值: t };
}

// ---------- 客户简称、分配方式 ----------

export const 简称上限 = 20;

// ---------- 关联客户 ----------

export const 关联说明上限 = 40;
/** 一对客户只记一行：小的 id 放 customerId、大的放 otherId。同一位不能关联自己（返回 null） */
export function 关联对(a: string, b: string): { customerId: string; otherId: string } | null {
  if (!a || !b || a === b) return null;
  return a < b ? { customerId: a, otherId: b } : { customerId: b, otherId: a };
}
/** 从这位客户这一头看，一行关联的「另一位」是谁 */
export const 另一头 = (行: { customerId: string; otherId: string }, 我: string): string => (行.customerId === 我 ? 行.otherId : 行.customerId);

// ---------- 联系人挂多位客户 ----------

/** 联系人挂到别的客户时填的「在这家的职位 / 关系」（P13 第 1 条），跟关联客户的说明一样长 */
export const 挂靠说明上限 = 关联说明上限;

// ---------- 联系人 ----------

export const 性别们 = ["男", "女"] as const;
export const 爱好上限 = 60;
export const 联系人地址上限 = 100;
/** 生日：只收 YYYY-MM-DD 的真实日子（2 月 30 日这种不收）；空 = null；不对 = undefined */
export function 认生日(v: unknown): string | null | undefined {
  if (v == null || String(v).trim() === "") return null;
  const t = String(v).trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (!m) return undefined;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const 日 = new Date(Date.UTC(y, mo - 1, d));
  if (日.getUTCFullYear() !== y || 日.getUTCMonth() !== mo - 1 || 日.getUTCDate() !== d || y < 1900 || y > 2100) return undefined;
  return t;
}

/** 联系人附件的两格（待定 19：名片和相册都是图片附件）。没分类的老附件算相册 */
export const 附件分类们 = ["名片", "相册"] as const;
export type 附件分类 = (typeof 附件分类们)[number];
export const 是附件分类 = (v: unknown): v is 附件分类 => (附件分类们 as readonly unknown[]).includes(v);

/**
 * 项目附件的几格（10-31）：合同附件（节点必填「合同附件」只数这一格）/ 方案（项目方案，节点必填「项目方案」只数这一格）/
 * 验收报告（11-08 M-必填-11：交付验收节点必填「验收报告」只数这一格，传一份就算；不新加字段，用附件的 tag）/ 其它。
 * 没分类的老项目附件算其它
 */
export const 项目附件分类们 = ["合同", "方案", "验收报告", "其它"] as const;
/** 传上了算节点必填的那几格（合同附件、项目方案、验收报告）：传了就按必填推一次 */
export const 算必填的项目附件分类: readonly string[] = ["合同", "方案", "验收报告"];
export const 是项目附件分类 = (v: unknown): v is (typeof 项目附件分类们)[number] => (项目附件分类们 as readonly unknown[]).includes(v);

/**
 * 号码类型字典（contactKind）的默认几项 → ContactMethod.kind 和验法（下标 = 字典默认项的序号，dict-kinds.ts 的默认顺序）。
 * 按序号认，不按名字认：设置里把「手机」改叫「手机号」，存的 kind 还是 phone。
 * 验：能用建档那套格式规矩的（手机 / 邮箱 / 微信 / 旺旺）按 验号码；座机、WhatsApp、传真和自己加的只做轻校验（号码格式没有定稿），
 * Telegram 认用户名或 + 开头的号码（验一行号码）。只能往末尾加：下标对着字典默认项的 id
 */
export const 内置号码种类: readonly { kind: string; 验?: 号码类型 }[] = [
  { kind: "phone", 验: "手机号" },
  { kind: "landline" },
  { kind: "wechat", 验: "微信" },
  { kind: "email", 验: "邮箱" },
  { kind: "whatsapp" },
  { kind: "wangwang", 验: "旺旺ID" },
  { kind: "fax" },
  { kind: "telegram" },
];
/**
 * 已从号码类型里去掉的两类（T-0221，E-1107 第 6、9 题）：不能再新选 / 新存，库里老行（迁移前的过渡态）照认、显示老叫法、标「已停用」，
 * 下拉里只给原来就带着它的那位联系人。WhatsApp 号码并入手机，Telegram 转备注，见 scripts/ent-t0221-contact-kinds.ts
 */
export const 已去掉的号码种类: ReadonlySet<string> = new Set(["whatsapp", "telegram"]);
/** 自己加的号码类型存成 custom:<叫法> */
export const 自定种类前缀 = "custom:";
export const 号码上限 = 80;
export const 每人最多号码 = 20;

/** 一个号码种类：字典里现在的叫法 + 存库的 kind + 验法 */
export type 号码种类 = { 名: string; kind: string; 验?: 号码类型 };

/** 字典项（id、叫法）→ 号码种类。默认项 id 是 dict-contactKind-<序号>（dict.ts 默认id） */
export function 认号码种类(项: { id: string; name: string }): 号码种类 {
  const m = /^dict-contactKind-(\d+)$/.exec(项.id);
  const 内置 = m ? 内置号码种类[Number(m[1])] : undefined;
  return 内置 ? { 名: 项.name, kind: 内置.kind, 验: 内置.验 } : { 名: 项.name, kind: `${自定种类前缀}${项.name}` };
}

/**
 * 验一个号（联系人表单交上来的一行）。按种类：有 验 的走 验号码；其余去首尾空格、压空白，长度不超；
 * 座机 / WhatsApp / 传真要有至少 5 位数字、只许数字和 + - ( ) 空格 #（分机）；Telegram 见 验Telegram。键 = 查重 / 去重比的规整值
 */
export function 验一行号码(种: 号码种类, 原: unknown, 选项: { 放过占位?: boolean } = {}): { ok: true; 值: string; 键: string } | { ok: false; error: string } {
  const s = typeof 原 === "string" ? 原.trim().replace(/\s+/g, " ") : "";
  if (!s) return { ok: false, error: `${种.名}没填` };
  if (s.length > 号码上限) return { ok: false, error: `${种.名}最多 ${号码上限} 个字` };
  if (种.验) {
    const r = 验号码(种.验, s, 选项);
    return r.ok ? { ok: true, 值: r.值, 键: r.键 } : { ok: false, error: `${种.名}「${s}」：${r.提示}` };
  }
  if (种.kind === "telegram") return 验Telegram(种.名, s);
  if (数字类.has(种.kind)) {
    if (像账号名(s)) return { ok: false, error: `${种.名}「${s}」：${要手机号话}` };
    // 座机带分机：「010-12345678-801」「010-12345678转801」和导入存成同一种写法（T-1657），不然分机连进号码里照着拨不通
    // 只收整格正好是「号＋分机」的：带别的字、两个号、分机超过 6 位的照旧报格式不对，一个字都不悄悄丢
    const 半 = 全角数字转半角(s);
    // 「转 / ext」后面到结尾只能是一个分机：「转801-802」这种两个分机连起来会成一个错的
    const 一个分机 = !/转|ext/i.test(半) || /(转|ext\.?)\s*\d{1,6}\s*$/i.test(半);
    const 分机 = 种.kind === "landline" && 一个分机 && !/[^\d\s\-－—–()（）]/.test(半.replace(/转|ext\.?/i, "")) ? 规整手机号(s) : "";
    if (/^0\d{9,11}转\d{1,6}$/.test(分机) && 分机.replace(/\D/g, "") === 半.replace(/\D/g, "") && !(!选项.放过占位 && 是占位号(分机.split("转")[0]))) return { ok: true, 值: 分机, 键: 通号键(分机) };
    const 数字 = s.replace(/\D/g, "");
    if (!/^[\d+\-()（）\s#]+$/.test(s.replace(/[０-９]/g, "0")) || 数字.length < 5 || 数字.length > 20) return { ok: false, error: `${种.名}「${s}」格式不对：只填数字（可以带 + - 和括号）` };
    // 座机 / WhatsApp / 传真填占位假号（P-全局-06）：拦下、叫人填真实号码
    if (!选项.放过占位 && 是占位号(s)) return { ok: false, error: `${种.名}「${s}」：${占位号提示(种.名)}` };
    return { ok: true, 值: s, 键: 通号种类.has(种.kind) ? 通号键(s) : 数字 };
  }
  return { ok: true, 值: s, 键: 自定号码键(s) };
}

/** 只认数字的几类：座机、WhatsApp、传真（查重键只留数字） */
const 数字类 = new Set(["landline", "whatsapp", "fax"]);
/** 和手机共用一个号键空间的几类（11-17）：座机、WhatsApp 的键按 通号键 算，和手机号的键（验号码 的 键）、导入的 归档号键 对得上 */
export const 通号种类: ReadonlySet<string> = new Set(["landline", "whatsapp"]);

/**
 * 座机 / WhatsApp 的查重键（11-17，和手机号的键同一个空间）：只留数字；00 国际前缀去掉；
 * 带 +86 / 0086（或 86 开头的 13 位）后面是大陆手机的去掉 86（同 归档号键）；+86 后面是区号座机的换回 0 开头（「+86 10 1234 5678」= 「010-12345678」）。
 * 国外号 = 去掉 + 的数字（和手机号国外号的键一样）
 */
export function 通号键(v: string): string {
  const t = 全角数字转半角(v).replace(/＋/g, "+").trim();
  const 国际 = /^(\+|00)/.test(t);
  let d = t.replace(/\D/g, "").replace(/^00(?=\d)/, "");
  if (/^861[3-9]\d{9}$/.test(d)) return d.slice(2);
  if (国际 && /^86[1-9]\d{8,10}$/.test(d)) d = `0${d.slice(2)}`;
  return d;
}

/** 库里老行的键可能是改口径之前记的（座机、WhatsApp 原来只留数字，带着 86）：查重时这几种都比 */
export function 号键变体(键: string): string[] {
  if (!键) return [];
  if (/^1[3-9]\d{9}$/.test(键)) return [键, `86${键}`];
  if (/^0[1-9]\d{8,10}$/.test(键)) return [键, `86${键.slice(1)}`];
  return [键];
}
/** Telegram 用户名：开头可带一个 @，5–32 位字母、数字、下划线 */
const Telegram用户名 = /^@?([A-Za-z0-9_]{5,32})$/;
const 加号开头 = (s: string) => /^[+＋]/.test(s);

/**
 * Telegram（10-30）：+ 开头的当手机号验（国际号码规矩，+86 后 11 位存成国内号）；其余当用户名，存原样，
 * 键 = 去掉 @、转小写（Telegram 用户名不分大小写）
 */
function 验Telegram(名: string, s: string): { ok: true; 值: string; 键: string } | { ok: false; error: string } {
  if (加号开头(s)) {
    const r = 验号码("手机号", s);
    return r.ok ? { ok: true, 值: r.值, 键: r.键 } : { ok: false, error: `${名}「${s}」：${r.提示}` };
  }
  const m = Telegram用户名.exec(s);
  if (!m) return { ok: false, error: `${名}「${s}」格式不对：填用户名（5–32 位字母、数字、下划线，可带 @），或 + 开头的号码` };
  return { ok: true, 值: s, 键: m[1].toLowerCase() };
}

/**
 * 自己加的号码类型的查重键（P13 第 2 条）：不分大小写，空格、横杠、括号、点这些分隔符去掉（「Ab-C (1)」和「abc1」算同一个）。
 * 去完什么都不剩的（整格都是符号）退回只去空格的样子，免得一串符号全撞在一起
 */
export function 自定号码键(s: string): string {
  const 去空 = s.toLowerCase().replace(/\s+/g, "");
  return 去空.replace(/[-－—–‐‑‒―_.。．·()（）[\]【】/\\]/g, "") || 去空;
}

/**
 * 联系人号码的查重键（导入用，P13 第 2 条）：库里存的是原样，导入那边拿不到 验号码 的结果，这里按 kind 把一个号算成
 * 和 联系人查重 同一个口径的键：手机去分隔符、去 +86 / 0086 / 00；邮箱、微信、旺旺去空格不分大小写；座机、WhatsApp、传真只留数字；
 * Telegram 号码同手机、用户名去 @ 转小写；自己加的走 自定号码键。算不出（空的、全是符号）返回 ""，不拿来比
 */
export function 联系人号查重键(kind: string, v: string | null | undefined): string {
  const s = String(v ?? "").trim();
  if (!s) return "";
  if (kind === "telegram") return 加号开头(s) ? 联系人号查重键("phone", s.replace(/^＋/, "+")) : (Telegram用户名.exec(s)?.[1].toLowerCase() ?? "");
  if (kind === "phone") return 号键(s).replace(/\./g, "").replace(/^00(?=\d)/, "").replace(/^86(?=1\d{10}$)/, "");
  if (kind === "email" || kind === "wechat" || kind === "wangwang") return s.toLowerCase().replace(/\s+/g, "");
  if (数字类.has(kind)) {
    const 数字 = 通号种类.has(kind) ? 通号键(s) : s.replace(/\D/g, "");
    return 数字.length >= 5 ? 数字 : "";
  }
  return 自定号码键(s).replace(/^[\p{P}\p{S}]+$/u, "");
}

/** 号码们里第一个手机 / 邮箱 / 微信 → 联系人老三格（列表、查重、导出还读这三格，企业版照填上，老的版本读得懂） */
export function 老三格(号码们: readonly { kind: string; value: string }[]): { phone: string | null; email: string | null; wechat: string | null } {
  const 第一 = (k: string) => 号码们.find((x) => x.kind === k)?.value ?? null;
  return { phone: 第一("phone"), email: 第一("email"), wechat: 第一("wechat") };
}

// ---------- 客户页摆法 ----------

/**
 * 客户页留哪几块（待定 14，10-27 会议「项目页是跟进记录主入口」）。只有企业版项目模式改；别的照旧全摆。
 *   留（蓝）：客户详情、联系人、项目信息、关联客户（新卡）、AI 面板
 *   移到项目（黄）：记录输入
 *   待办客户和项目两处都留（10-29 会议待定 14）
 *   客户页不放（红）：转让（走整客户转让）、背调、下次跟进
 * 10-29 P14 又定：
 *   跟进去项目 —— 「跟进」按钮跳到项目（一个直接跳、多个菜单挑、没有就新建项目），菜单里带「转让」（复用整客户转让）
 *   沟通汇总 —— 时间线改成只读「沟通记录」，汇总各项目的跟进（每条标项目、点了去项目）
 *   背调卡 —— 客户背调单独一张卡（不挂在 AI 面板、「跟进」菜单里）
 * 客户详情里划掉的旧字段（第 22、29、30 条：行业、职位、国家、WhatsApp、邮箱、微信、阿里 ID、旧客户等级、预计签约、客户属性）也一起不摆，库里照留
 */
export function 客户页摆法(企业项目模式: boolean) {
  const 老 = !企业项目模式;
  return {
    记录输入: 老,
    待办: true,
    下次跟进: 老,
    转让: 老,
    背调: 老,
    旧字段: 老,
    关联客户: 企业项目模式,
    新字段: 企业项目模式,
    新建项目: 企业项目模式,
    跟进去项目: 企业项目模式,
    沟通汇总: 企业项目模式,
    背调卡: 企业项目模式,
  } as const;
}
