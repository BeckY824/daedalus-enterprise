/**
 * 发票、回款凭证、财务确认的纯规则（金额第二刀 B1 单）。不碰库、不碰开关，浏览器和服务端都能 import。
 *
 * 三处还在等 Even 回（E-1286 第 1、2、4 题），各收进下面一个常量 / 函数，默认按 A 写；Even 回 B 只改常量那一行，别处不动：
 *   ① 发票录不录金额      → 发票录金额（A = 录，已开票金额由发票自动加总；B = 只传图，已开票金额仍手填）
 *   ② 回款凭证谁能传      → 凭证谁能传（A = 负责人和财务；B = 仅财务）；判断在 能传凭证口径
 *   ③ 结算确认后已开票金额财务能不能改 → 确认后财务能改已开票（A = 能；B = 不能，先由系统管理员撤销确认）；判断在 确认后能改发票
 * 每个判断函数都带「口径」参数（默认就是上面的常量），所以用例能把 A、B 两种答案都跑一遍。
 */
import { parseDateInput } from "@/lib/date-input";
import { 是币种 } from "@/lib/currency";
import { hasVisibleText } from "@/lib/form-validation";

/** ① A = 发票录金额（建 / 改发票要填金额、币种、开票日；已开票金额 = 有效发票按币种加总） */
export const 发票录金额 = true;

export type 凭证上传口径 = "负责人和财务" | "仅财务";
/** ② A = 项目负责人和财务都能传回款凭证（系统管理员兜底，两种口径都能传） */
export const 凭证谁能传: 凭证上传口径 = "负责人和财务";

/** ③ A = 结算确认之后财务还能录 / 改 / 作废发票（开票常在确认之后分几次开）；系统管理员不受限 */
export const 确认后财务能改已开票 = true;

/** ② 的判断：身份三个布尔 → 能不能传。系统管理员两种口径都能；负责人只在 A 口径能；财务两种口径都能 */
export function 能传凭证口径(身份: { 系统管理员: boolean; 负责人: boolean; 财务: boolean }, 口径: 凭证上传口径 = 凭证谁能传): boolean {
  if (身份.系统管理员 || 身份.财务) return true;
  return 口径 === "负责人和财务" && 身份.负责人;
}

/** ③ 的判断：这个项目结算已确认、操作人不是系统管理员时，按口径放不放（没确认 = 放） */
export function 确认后能改发票(状态: { 结算已确认: boolean; 系统管理员: boolean }, 财务能改: boolean = 确认后财务能改已开票): boolean {
  if (!状态.结算已确认) return true;
  return 状态.系统管理员 || 财务能改;
}

/**
 * 「回款已确认」的唯一判断（给 amtC 的汇率锁、回款删除、凭证上传 / 删除共用）：确认时刻有值 = 已确认。
 * 签名：(r: { confirmedAt?: Date | string | null }) => boolean；传整行、只传这一列都行；不看开关（确认过就是确认过）
 */
export function 回款已确认(r: { confirmedAt?: Date | string | null } | null | undefined): boolean {
  return !!r && r.confirmedAt != null && r.confirmedAt !== "";
}

/** 没凭证确认时选的两种（E-1300④）：现金没有凭证 / 凭证后补（确认后仍可传凭证，金额照锁） */
export type 无凭证原因 = "cash" | "later" | "platform";
export const 无凭证原因们: readonly 无凭证原因[] = ["cash", "later"];
export const 无凭证原因字: Record<无凭证原因, string> = { cash: "现金，没有凭证", later: "凭证后补", platform: "平台结算，已查账" };
/** platform 只在财务板块（finance-board）开着时认，调用方传；不进 无凭证原因们（对账表、老界面照旧两种） */
export const 是无凭证原因 = (v: unknown, 平台可选 = false): v is 无凭证原因 => typeof v === "string" && ((无凭证原因们 as readonly string[]).includes(v) || (平台可选 && v === "platform"));
export const 没凭证要选话 = "这笔回款还没有凭证：请选「现金，没有凭证」或「凭证后补」再确认";
export const 退回要原因话 = "退回凭证要写原因";
export const 凭证已退回话 = "这个凭证已经退回过了";
export const 已确认不能退回话 = "这笔回款已经确认，不能退回凭证；要改先请系统管理员撤销确认";
export const 不能退回凭证话 = "只有财务或系统管理员能退回凭证";
export const 退回的不能删话 = "退回过的凭证留作痕迹，不能删；请重新上传";
export const 回款确认了不能删话 = "这笔回款已经确认，不能删除";

/**
 * 确认后还能不能传凭证（E-1300④）：只有「凭证后补」那一种；金额、日期、汇率照样锁、删凭证也照样锁。
 * 签名：(r: { confirmedAt, noProofKind }) => boolean
 */
export function 确认后还能补凭证(r: { confirmedAt?: Date | string | null; noProofKind?: string | null } | null | undefined): boolean {
  return 回款已确认(r) && r?.noProofKind === "later";
}

/** 还欠凭证 = 已确认、选了「凭证后补」、有效凭证（没被退回的）一个都没有 */
export function 还欠凭证(r: { confirmedAt?: Date | string | null; noProofKind?: string | null }, 有效凭证数: number): boolean {
  return 确认后还能补凭证(r) && 有效凭证数 <= 0;
}

// ---------------------------------------------------------------- 发票

export const 发票金额上限 = 1e12;
export const 撤销原因上限 = 200;

/** 发票号码最长字数 / 一张票最多含几个订单 */
export const 发票号码上限 = 40;
export const 含订单数上限 = 50;

export type 发票规整 = {
  amount: number | null; currency: string; invoiceDate: Date | null;
  /** 规整后的发票号码（NFKC、去空白、大写）；必填 */
  invoiceNo: string;
  /** 首次录这个号码时声明的「这张票含几个订单」（≥2）和整张票金额；没声明 = null */
  orderCount: number | null; invoiceTotal: number | null;
};

/** 发票号码规整：全角转半角、去掉所有空白和零宽字符（零宽空格 / 连接符 / 方向标记 / BOM）、字母大写；比对重复一律用规整后的值 */
export const 规整发票号码 = (x: unknown): string => (typeof x === "string" ? x.normalize("NFKC").replace(/[\s\u200b-\u200f\u2060\ufeff]+/g, "").toUpperCase() : "");

/**
 * 规整一张发票。录金额口径：金额 > 0、两位小数、币种认得、开票日要选；不录金额口径：金额一律存空，币种缺省取项目币种，开票日可空。
 * 发票号码必填（E-1300①）。可选声明「含几个订单」（≥2）+ 整张票金额（录金额口径下必填、不小于本行金额）：只在这个号码第一次录时有意义，别的订单录同号时由 proof-db 按已有声明查。
 */
export function 规整发票(x: unknown, 项目币种: string, 录金额: boolean = 发票录金额, /** 财务板块开着（T-1056）：标明红字（red）的票收负数 */ 收红字: boolean = false): 发票规整 | { error: string } {
  const v = (x ?? {}) as { amount?: unknown; currency?: unknown; invoiceDate?: unknown; invoiceNo?: unknown; orderCount?: unknown; invoiceTotal?: unknown; red?: unknown };
  const 号 = 规整发票号码(v.invoiceNo);
  if (!号) return { error: 发票号码要填话 };
  if ([...号].length > 发票号码上限) return { error: `发票号码最多 ${发票号码上限} 个字符` };
  const 币 = v.currency == null || v.currency === "" ? (录金额 ? null : 项目币种) : v.currency;
  if (!是币种(币)) return { error: "币种要选一个" };
  const 日 = v.invoiceDate == null || v.invoiceDate === "" ? null : parseDateInput(v.invoiceDate as string);
  if (v.invoiceDate != null && v.invoiceDate !== "" && !日) return { error: "开票日期要选一天" };
  let 单数: number | null = null;
  let 整张: number | null = null;
  if (v.orderCount != null && v.orderCount !== "") {
    if (typeof v.orderCount !== "number" || !Number.isInteger(v.orderCount) || v.orderCount < 2 || v.orderCount > 含订单数上限) return { error: `一张票含几个订单要填 2 到 ${含订单数上限} 的整数` };
    单数 = v.orderCount;
  }
  if (!录金额) return { amount: null, currency: 币, invoiceDate: 日, invoiceNo: 号, orderCount: 单数, invoiceTotal: null };
  if (!日) return { error: "开票日期要选一天" };
  const a = typeof v.amount === "number" ? v.amount : Number.NaN;
  const 红 = 收红字 && v.red === true;
  if (红 && !(Number.isFinite(a) && a < 0)) return { error: "红字发票的金额要填负数" };
  if (红 && 单数 != null) return { error: "红字发票不能填「含几个订单」" };
  if (!红 && (!Number.isFinite(a) || a <= 0)) return { error: "发票金额要大于 0" };
  if (Math.abs(a) > 发票金额上限) return { error: "发票金额太大了，看看是不是多打了几个 0" };
  if (Math.abs(a * 100 - Math.round(a * 100)) > 1e-6) return { error: "发票金额最多两位小数" };
  if (单数 != null) {
    const t = typeof v.invoiceTotal === "number" ? v.invoiceTotal : Number.NaN;
    if (!Number.isFinite(t) || t <= 0) return { error: 整张票金额要填话 };
    if (t > 发票金额上限 || Math.abs(t * 100 - Math.round(t * 100)) > 1e-6) return { error: "整张票金额要大于 0、最多两位小数" };
    if (t + 1e-6 < a) return { error: 整张票小于本行话 };
    整张 = Math.round(t * 100) / 100;
  }
  return { amount: Math.round(a * 100) / 100, currency: 币, invoiceDate: 日, invoiceNo: 号, orderCount: 单数, invoiceTotal: 整张 };
}

export type 发票行 = { amount: number | null; currency: string };

// ---------------------------------------------------------------- 作废和红字只做一样（T-1396）：两头各先问一次，照记能存

export const 作废过还录红字话 = "这张票已经作废，再记红字会多减一次，还要录吗？";
export const 重开后红字话 = "有一张同额的票已经作废，这笔红字要是冲它的，会再减一次，确认要记吗？";
export const 红冲过还作废话 = "已经有红字冲掉它，再作废会多扣一次，还要作废吗？";
type 红废行 = 发票行 & { id: string; voidedAt: Date | string | null };
const 正好 = (i: 红废行, 数: number, 币: string) => i.currency === 币 && i.amount != null && Math.abs(i.amount - 数) < 0.005;

/** 录 / 改成红字前：本订单有作废掉的同额同币原票（重开过也算，库里分不出红的是哪张） = 要先问。本张 = 正在改的那张 */
export function 红字要问(行们: readonly 红废行[], 本张: string | null, 数: number | null, 币: string): boolean {
  if (数 == null || 数 >= 0) return false;
  return 行们.some((i) => i.id !== 本张 && i.voidedAt && 正好(i, -数, 币));
}

/** 红字要问时问哪一句：本订单另有同额同币的有效票时分不出冲的是哪张（可能重开过，也可能是同额两期），话别说死 */
export const 红字问话 = (行们: readonly 红废行[], 本张: string | null, 数: number, 币: string): string =>
  行们.some((i) => i.id !== 本张 && !i.voidedAt && 正好(i, -数, 币)) ? 重开后红字话 : 作废过还录红字话;

/** 作废正数票前：本订单有同币种、金额正好相反的有效红字 = 要先问 */
export function 作废要问(行们: readonly 红废行[], 本: 发票行): boolean {
  const 数 = 本.amount;
  return 数 != null && 数 > 0 && 行们.some((i) => !i.voidedAt && 正好(i, -数, 本.currency));
}
export type 已开票合计结果 = {
  /** 已开票合计的数：主币种那一份（没有有效发票 = 手填数） */
  数: number | null;
  币种: string | null;
  来源: "手填" | "发票";
  有效发票数: number;
  /** 手填的原值（来源 = 发票时也带着，不丢） */
  手填: number | null;
  /** 有发票、且手填数还在、且和发票合计对不上：标「手填 X，请财务核对」 */
  需核对: boolean;
  /** 各币种各自的合计（不同币种不相加）；一种币种时也是一项 */
  分币种: { 币种: string; 数: number }[];
  多币种: boolean;
};

const 两位 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * 已开票合计：没有有效发票 → 手填数；有 → 有效发票加总。不同币种不相加：数 = 主币种（项目币种在发票里有就用它，否则合计最大的币种）那一份，别的币种看 分币种。
 * 发票们 只传「有效」的（作废的不进来）。不录金额口径下发票没有金额，一律当没有有效发票：已开票金额仍是手填数。
 * 第一张发票传上来时手填数原样带在 手填 里（不丢），需核对 = true，界面写 手填话(X)。
 * 作废数 = 这个项目作废过的发票张数：录过发票、有效的作废光了 → 合计 0（来源 = 发票），不退回手填数；从没录过发票才是手填数。
 */
export function 已开票合计of(手填: number | null | undefined, 发票们: readonly 发票行[], 项目币种: string | null = null, 录金额: boolean = 发票录金额, 作废数: number = 0): 已开票合计结果 {
  const 手 = 手填 == null || !Number.isFinite(手填) ? null : 手填;
  const 有金额 = 录金额 ? 发票们.filter((i) => i.amount != null && Number.isFinite(i.amount)) : [];
  // 录过发票、现在一张有效的都不剩（全作废了）：合计是 0，不退回手填数（E-1296 补）；手填原值仍带着、不丢
  if (!有金额.length && 录金额 && 发票们.length === 0 && 作废数 > 0) return { 数: 0, 币种: 项目币种, 来源: "发票", 有效发票数: 0, 手填: 手, 需核对: false, 分币种: [], 多币种: false };
  if (!有金额.length) return { 数: 手, 币种: 项目币种, 来源: "手填", 有效发票数: 发票们.length, 手填: 手, 需核对: false, 分币种: [], 多币种: false };
  const 合 = new Map<string, number>();
  for (const i of 有金额) 合.set(i.currency, (合.get(i.currency) ?? 0) + (i.amount as number));
  const 分币种 = [...合].map(([币种, 数]) => ({ 币种, 数: 两位(数) })).sort((a, b) => b.数 - a.数 || a.币种.localeCompare(b.币种));
  const 主 = (项目币种 && 分币种.find((x) => x.币种 === 项目币种)) || 分币种[0];
  const 同币 = 手 != null && (!项目币种 || 项目币种 === 主.币种);
  return {
    数: 主.数, 币种: 主.币种, 来源: "发票", 有效发票数: 发票们.length, 手填: 手,
    需核对: 手 != null && 手 > 0 && !(同币 && 两位(手) === 主.数 && 分币种.length === 1),
    分币种, 多币种: 分币种.length > 1,
  };
}

export const 手填话 = (x: number): string => `手填 ${x}，请财务核对`;

/** 已开票超过可开票金额：不另编规矩，沿用开票页现有「已开满 / 部分」档（开票状态of）；这里只给一个纯判断，同币种才比 */
export function 超可开票(已开: number | null, 可开: number | null, 已开币种: string | null, 可开币种: string | null): boolean {
  if (已开 == null || 可开 == null || 已开币种 !== 可开币种) return false;
  return 已开 > 可开;
}

// ---------------------------------------------------------------- 手填发票自动对到开票申请（T-1056 界面-11，E-1606）

/** 抬头比对：全角转半角、去掉空白、不分大小写 */
const 抬头同 = (x: string) => x.normalize("NFKC").replace(/[\s\u200b-\u200f\u2060\ufeff]+/g, "").toLowerCase();
/** 抬头、金额、币种都对得上的在途申请：正好一张给 id；多张让财务自己选 */
export function 自动对申请(申请们: readonly { id: string; title: string; amount: number; currency: string }[], 填: { 抬头: string; 数: number | null; 币: string }): { id?: string; 几张: number } {
  const 抬头 = 抬头同(填.抬头);
  const 中 = 抬头 && 填.数 != null ? 申请们.filter((a) => 抬头同(a.title) === 抬头 && a.currency === 填.币 && 钱同(a.amount, 填.数)) : [];
  return { ...(中.length === 1 ? { id: 中[0].id } : {}), 几张: 中.length };
}

// ---------------------------------------------------------------- 同号已录的订单（拦住的话、核对清单用）

/** 这个号码已经录在哪个订单、谁录的。订单名服务端已按「公海名打码」处理过；不带金额（别的订单的钱不往外给） */
export type 已录项 = { 订单名: string; 登记人: string; 在回收站: boolean; 在公海: boolean };
/** 一句「已录在 …」拼到拦住的话后面：订单名、登记人、在回收站 / 公海 */
export function 已录说明(项们: readonly 已录项[]): string {
  if (!项们.length) return "";
  return `（已录在：${项们.map((x) => `「${x.订单名}」${x.在回收站 ? "（在回收站）" : ""}${x.在公海 ? "（在公海）" : ""}，登记人 ${x.登记人}`).join("；")}）`;
}

// ---------------------------------------------------------------- 话

export const 外币没汇率不能确认话 = "这笔外币回款还没有汇率，请先补汇率再确认";
export const 凭证关着话 = "凭证和确认还没打开";
export const 不能看凭证话 = "你没有看这个项目金额的权限";
export const 不能传凭证话 = "只有项目负责人或财务能传回款凭证";
export const 只有财务传凭证话 = "只有财务能传回款凭证";
export const 不能写发票话 = "只有财务或系统管理员能录发票";
export const 不能确认回款话 = "只有财务或系统管理员能确认回款";
export const 不能撤销回款确认话 = "只有系统管理员能撤销回款确认";
export const 撤销要原因话 = "撤销确认要写原因";
export const 已开票跟发票走话 = "这个订单的已开票金额是发票合计，要改请到发票里改";
export const 作废要原因话 = "作废发票要写原因";
export const 钱同 = (a: number | null, b: number | null) => a === b || (a != null && b != null && Math.abs(a - b) < 0.005);
/** 整张票金额算不算改了（界面和服务端同一份）：号码没变 = 有出入就算（填上、去掉也算）；换了号码 = 两边都有数、且不同才算（换到别的号码，原来那张票的声明本来就不带过去） */
export const 整张票变了 = (同号: boolean, 前: number | null, 后: number | null): boolean => (同号 || (前 != null && 后 != null)) && !钱同(前, 后);
/** 改的是哪个金额：含多个订单的票分清「本订单金额」和「整张票金额」，普通票就叫「金额」 */
export const 改额叫法 = (本变: boolean, 整变: boolean, 多单: boolean): string => (整变 ? (本变 ? "本订单金额和整张票金额" : "整张票金额") : 多单 ? "本订单金额" : "金额");
/** 没带原因就提交：多半是页面还是旧的、没有选原因那一块，所以带上「请刷新」 */
export const 改金额要原因话 = (叫: string) => `改${叫 === "金额" ? "发票金额" : 叫}要写原因；没看到选原因的地方，请刷新页面再改`;
/** 打开「改」之后别人先改了这张票的金额（T-0751） */
export const 金额刚被改过话 = "这张发票刚被别人改过金额，没有保存；请点「取消」看最新金额，再重新改";
export const 整张刚被改过话 = "这张发票的整张票金额刚被别人改过，没有保存；请点「取消」看最新金额，再重新改";
export const 发票号码要填话 = "发票号码要填";
/** 发票号码格下面的一句提示（T-0458，E-1430 选 A：不另设「发票代码」格，老式票代码 + 号码连着填） */
export const 发票号码提示 = "老式票：发票代码 + 号码连着填";
/** 人民币票只填了纯 8 位号码时的软提示（不拦保存） */
export const 发票号码软提示 = "老式票请连发票代码一起填";
export const 整张票金额要填话 = "一张票含几个订单时，要填整张票的金额";
export const 整张票小于本行话 = "整张票金额不能小于这一行的金额";
export const 本项目同号话 = "这个项目里已经有这个号码的发票（作废的不算），不能重复录";
export const 同号没声明话 = "这个发票号码已经在别的订单录过，而且第一次录时没有声明「含几个订单」，不能重复录。如果这张票确实含几个订单，请把第一张作废后重新录，并在第一次录时声明";
export const 回收站先恢复话 = "先请系统管理员恢复这个订单，再作废";
export const 同号没声明回收站话 = `这个发票号码已经在别的订单录过，而且第一次录时没有声明「含几个订单」，不能重复录。如果这张票确实含几个订单，请${回收站先恢复话}第一张后重新录，并在第一次录时声明`;
export const 同号订单满话 = "这张票第一次录时声明的订单数已经用完了，不能再加订单";
export const 同号币种不同话 = "同一个号码的发票币种要和第一张一致";
export const 同号超整张话 = "这个号码在各订单上录的金额合计超过了整张票的金额";
export const 同号声明不能改话 = "这个号码已有别的订单在用，含几单和整张金额不能改；要改先把各订单这张票作废再重录";
export const 同号要核对话 = "这个号码在别的订单已经录过，请财务核对下面的订单后再存";
export const 同号被引用话 = "这个号码已被别的订单引用，不能改号码；要改请先作废再新增";
export const 同号先到话 = "刚有人先录了同一个号码，请刷新后再看";
export const 确认后不能改话 = "这个项目的结算已确认，发票不能直接改：请把原发票作废，再新增一张";
export const 确认后发票附件不能删话 = "这个项目的结算已确认，发票附件只能再传、不能删；要删请先请系统管理员撤销结算确认";
export const 发票已作废话 = "这张发票已作废，不能再改";
/** 作废发票 / 退回凭证的「其他原因」（E-1340）：不加列，存成「其他原因：<写的话>」，写的话去空格后 1–50 字，只当文字显示 */
export const 其他原因项 = "其他原因";
export const 其他原因前缀 = "其他原因：";
export const 其他原因上限 = 50;
export const 其他原因要写话 = `选「其他原因」要写一句（1–${其他原因上限} 个字）`;
export const 原因不在名单话 = "原因要从列表里选";
/** 原因判断（服务端重判）：在名单里的原样收；「其他原因：xxx」要有 1–50 字；名单外的、光写「其他原因」没写字的、超长的都拒。返回存库的值 */
export function 规整原因(原因: unknown, 名单: readonly string[]): { ok: true; 值: string } | { ok: false; error: string } {
  const 说 = typeof 原因 === "string" ? 原因.trim() : "";
  if (!说) return { ok: false, error: "要写原因" };
  if ([...说].length > 撤销原因上限) return { ok: false, error: 原因太长话 };
  if (说 === 其他原因项) return { ok: false, error: 其他原因要写话 };
  if (说.startsWith(其他原因前缀)) {
    if (!名单.includes(其他原因项)) return { ok: false, error: 原因不在名单话 };
    const 话 = 说.slice(其他原因前缀.length).trim();
    if (!hasVisibleText(话)) return { ok: false, error: 其他原因要写话 };
    if ([...话].length > 其他原因上限) return { ok: false, error: 其他原因要写话 };
    return { ok: true, 值: `${其他原因前缀}${话}` };
  }
  if (!名单.includes(说)) return { ok: false, error: 原因不在名单话 };
  return { ok: true, 值: 说 };
}
export const 原因太长话 = `原因最多 ${撤销原因上限} 个字`;
export const 已确认锁住话 = "这笔回款已经确认，要改先请系统管理员撤销确认";
export const 没确认不能撤销话 = "这笔回款还没确认";
export const 结算确认后不能改发票话 = "这个项目的结算已确认，开票要改先请系统管理员撤销结算确认";
export const 回款不在话 = "这笔回款已经不在了，刷新看看";
export const 发票不在话 = "这张发票已经不在了，刷新看看";
export const 项目不在话 = "这个项目已经不在了，刷新看看";
export const 公海里不能写话 = "这个项目在公海里，先领取再改";
export const 附件不在话 = "找不到这个附件";
