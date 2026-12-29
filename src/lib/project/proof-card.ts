/**
 * 发票卡、回款凭证 / 财务确认的界面规则（金额第二刀 B2 单）：纯函数，浏览器和服务端都能 import，不碰库、不碰开关。
 * 三处待 Even 定的常量（proof-rules.ts）不在这里重复：服务端算好「能写 / 能传 / 能确认」旗再给界面，界面只认旗，所以 A、B 两种答案界面都不会多露按钮。
 */
import type { 原因门槛 } from "@/lib/enterprise/reason-text";
import { 金额 } from "@/lib/currency";
import { 手填话, 其他原因项, 其他原因前缀, 其他原因上限 } from "./proof-rules";

/** 给原因框：末尾「其他原因」要写一句、必填、最多 50 字 */
export const 原因其他设定 = { 项: 其他原因项, 前缀: 其他原因前缀, 上限: 其他原因上限 } as const;

export const 发票卡落点 = "project-invoices-fold";
/** 回款卡里第一笔等这个人确认的那一行 */
export const 到账落点 = "project-pay-wait";
/** 退款卡（登记退款、确认取消都在这张） */
export const 退款卡落点 = "project-refund";
/** 项目金额总览卡（填结算、确认结算在这张） */
export const 金额总览落点 = "project-amount";
export const 发票作废原因选项 = ["开错了", "客户退票", "重新开具", "金额调整", 其他原因项] as const;
/** 改发票金额的原因（T-0751，E-1492）：写法和作废原因一致 */
export const 发票改金额原因选项 = ["金额录错了", "币种选错了", "和发票票面对不上", 其他原因项] as const;
export const 撤销确认原因选项 = ["金额录错了", "到账日期不对", "重复确认", "凭证有误"] as const;
/** 凭证只收图片和 PDF（界面 accept 和服务端同一份） */
export const 退回原因选项 = ["凭证看不清", "金额对不上", "不是这笔回款的凭证", "文件有误", 其他原因项] as const;
export const 凭证accept = "image/jpeg,image/png,image/gif,image/webp,image/bmp,application/pdf,.jpg,.jpeg,.png,.gif,.webp,.bmp,.pdf";
export const 凭证类型话 = "凭证只收图片（JPG、PNG、GIF、WebP、BMP）和 PDF";
export const 传凭证失败话 = (原因: string) => `没传上：${原因}。可以再点一次重试`;

const 图片们 = new Set(["image/jpeg", "image/png", "image/gif", "image/webp", "image/bmp"]);
/** 凭证文件收不收：回 null = 收；否则一句话。同时看类型和扩展名（浏览器给空类型时按扩展名认） */
export function 凭证不收说明(名字: string, mime: string): string | null {
  const 类 = (mime || "").toLowerCase();
  const 扩 = /\.([a-z0-9]+)$/i.exec(名字 || "")?.[1]?.toLowerCase() ?? "";
  if (图片们.has(类) || 类 === "application/pdf") return null;
  if ((!类 || 类 === "application/octet-stream") && (["jpg", "jpeg", "png", "gif", "webp", "bmp", "pdf"] as string[]).includes(扩)) return null;
  return `「${名字 || "这个文件"}」${凭证类型话}`;
}

export const 按扩展认 = (名: string): string => {
  const e = /\.([a-z0-9]+)$/i.exec(名)?.[1]?.toLowerCase();
  return e === "pdf" ? "application/pdf" : e === "png" ? "image/png" : e === "gif" ? "image/gif" : e === "webp" ? "image/webp" : e === "bmp" ? "image/bmp" : e === "jpg" || e === "jpeg" ? "image/jpeg" : "";
};

/** 最近一次改金额：谁、从多少改到多少、原因（读操作记录，见 invoice-change.ts）；整张 = 那次也改了整张票金额，只给能写发票的人 */
export type 改金额记 = { 人: string; 原因: string; 前: { amount: number | null; currency: string }; 后: { amount: number | null; currency: string }; 整张?: { 前: number | null; 后: number | null } };
export type 发票卡条 = {
  /** 以下四样只在财务板块开着时带：票种、税点；能写的人另带分给几单、还差多少没分 */
  票种?: string; 税点?: number; 整张单数?: number; 还差?: number;
  id: string; amount: number | null; currency: string; invoiceDate: string | null; 登记人: string | null; 附件数: number;
  /** 有原件但这个人拿不到（一票涉及几个负责人）：卡上写一句找财务 */
  原件找财务?: true;
  已作废: boolean; 作废人: string | null; 作废原因: string | null; 作废时刻: string | null;
  发票号码: string | null; 含订单数: number | null; 整张票金额: number | null;
  /** 没改过金额 = 没有 */
  改金额?: 改金额记 | null;
};
export type 发票卡数据 = {
  projectId: string;
  /** 原因填写开着（T-1041）：作废原因改手填，带门槛；没这项 = 照旧点选 */
  原因门槛?: 原因门槛;
  发票们: 发票卡条[];
  /** 有效发票按币种分行（不同币种不相加）；不录金额口径下为空 */
  合计: { 币种: string; 数: number }[];
  /** 手填数对不上发票合计时的一句话「手填 X，请财务核对」；对得上 / 没手填 = null */
  核对话: string | null;
  /** 口径 ①：发票录不录金额（false = 只传图，已开票金额仍手填） */
  录金额: boolean;
  /** 财务板块开着（T-1056）：表单摆「红字发票」勾选；关着不带这一项 */
  红字?: boolean;
  /** 能不能新增 / 改 / 作废 / 传附件：权限 + 口径 ③ 已合并，界面只认这一个旗 */
  能写: boolean;
  /** 能写 = false 是因为「结算已确认、口径 ③ 不放财务」时的说明；其余原因 = null（不摆按钮、不多说） */
  锁话: string | null;
  默认币: string;
  /** 「发票自动识别」开关开着（默认关）：关着新增发票不摆「上传发票自动填」，完全手填 */
  识别开: boolean;
  /** 有有效发票且录金额：项目上、结算块里的已开票金额只读（点了跳到这张卡） */
  有有效发票: boolean;
  /** 项目结算已确认：发票只能作废 + 新增，不摆「改」（系统管理员也一样） */
  结算已确认: boolean;
  /** 当前登录人是不是系统管理员（删凭证只有上传人本人或系统管理员） */
  我: { id: string; 系统管理员: boolean };
};
export type 回款凭证项 = {
  已确认: boolean; 确认人: string | null; 确认时刻: string | null; 凭证数: number;
  /** 没被退回的凭证个数（没有 = 确认时要选「现金」或「凭证后补」）；老调用方不带 = 按 凭证数 算 */
  有效凭证数?: number;
  /** 确认时选的：cash 现金 / later 凭证后补 */
  没凭证?: string | null;
  /** 已确认、选了凭证后补、还一个有效凭证都没有：列表上标「欠凭证」 */
  欠凭证?: boolean;
  /** 财务板块开着：回单流水号在别处用过 */
  重号话?: string;
};
export type 回款凭证数据 = { /** 原因填写开着（T-1041）：撤销原因改手填 */ 原因门槛?: 原因门槛; 各笔: Record<string, 回款凭证项>; 能确认: boolean; 能撤销: boolean; 能传: boolean; /** 能记回款、删未确认回款：能改项目的人，或凭证开着时的财务名单（服务端算好；只回款卡的「删除」「记一笔」认它，不放宽页面的 可改） */ 能管回款: boolean; 我: { id: string; 系统管理员: boolean }; /** 财务板块开着且这一单是平台单：没凭证时多一项「平台结算，已查账」 */ 平台单?: true; /** 财务板块开着：回款框多「回单流水号」「付款方」 */ 板块?: true; /** 「到账截图识别」开着（切换视图时不带）：没有它记回款处不摆入口、也不发请求 */ 到账截图?: true };
export type 凭证卡数据 = { 发票卡: 发票卡数据; 回款: 回款凭证数据 };

/** 发票排序：有效的按开票日（空的最后）、建的先后在前，作废的灰显排最后（作废时刻早的在前） */
export function 发票排序<T extends { id: string; invoiceDate: string | null; 已作废: boolean; 作废时刻: string | null }>(们: readonly T[]): T[] {
  const 序 = (a: T, b: T) => (a.invoiceDate ?? "9999").localeCompare(b.invoiceDate ?? "9999") || a.id.localeCompare(b.id);
  const 有 = 们.filter((i) => !i.已作废).sort(序);
  const 废 = 们.filter((i) => i.已作废).sort((a, b) => (a.作废时刻 ?? "").localeCompare(b.作废时刻 ?? "") || a.id.localeCompare(b.id));
  return [...有, ...废];
}

export const 发票金额字 = (i: { amount: number | null; currency: string }): string => (i.amount == null ? "—" : 金额(i.amount, i.currency));
/** 从多少改到多少：只写变了的；含多个订单的票分开写「本订单金额」「整张票金额」 */
export function 改金额字(记: Pick<改金额记, "前" | "后" | "整张">, 多单: boolean): string {
  const 本变 = 记.前.amount !== 记.后.amount || 记.前.currency !== 记.后.currency;
  return [
    ...(本变 || !记.整张 ? [`${多单 || 记.整张 ? "本订单金额 " : ""}${发票金额字(记.前)} → ${发票金额字(记.后)}`] : []),
    ...(记.整张 ? [`整张票金额 ${发票金额字({ amount: 记.整张.前, currency: 记.前.currency })} → ${发票金额字({ amount: 记.整张.后, currency: 记.后.currency })}`] : []),
  ].join("，");
}
export const 开票日字 = (iso: string | null): string => (iso ? iso.slice(0, 10) : "—");

/** 合计分行（有效发票按币种加，最多两位小数；作废、没金额的不进） */
export function 发票合计分行(们: readonly { amount: number | null; currency: string; 已作废: boolean }[]): { 币种: string; 数: number }[] {
  const m = new Map<string, number>();
  for (const i of 们) if (!i.已作废 && i.amount != null) m.set(i.currency, (m.get(i.currency) ?? 0) + i.amount);
  return [...m].map(([币种, 数]) => ({ 币种, 数: Math.round((数 + Number.EPSILON) * 100) / 100 })).sort((a, b) => b.数 - a.数 || a.币种.localeCompare(b.币种));
}
export const 核对话of = (手填: number | null, 需核对: boolean): string | null => (需核对 && 手填 != null ? 手填话(手填) : null);

/** 发票卡按钮：只认服务端给的 能写 旗；作废的行一个按钮都没有（附件只能看） */
export function 发票行按钮(能写: boolean, 已作废: boolean, 结算已确认: boolean = false) {
  const 动 = 能写 && !已作废;
  return { 改: 动 && !结算已确认, 作废: 动, 传附件: 动, 删附件: 动 };
}
/** 发票卡整体：能写才摆「新增发票」；口径 ① B（不录金额）时表单不摆金额格 */
export const 摆新增发票 = (d: Pick<发票卡数据, "能写">) => d.能写;
export const 摆金额格 = (d: Pick<发票卡数据, "录金额">) => d.录金额;

/** 回款每笔的按钮：已确认的不能传 / 删凭证、不能删回款、不能改汇率；确认只给能确认的，撤销只给系统管理员 */
export function 回款凭证按钮(项: 回款凭证项 | undefined, 权: Pick<回款凭证数据, "能确认" | "能撤销" | "能传">) {
  const 已确认 = !!项?.已确认;
  return {
    传凭证: 权.能传 && (!已确认 || (!!项?.已确认 && 项.没凭证 === "later")),
    删凭证: 权.能传 && !已确认,
    退回: 权.能确认 && !已确认,
    看凭证: (项?.凭证数 ?? 0) > 0,
    确认: 权.能确认 && !已确认,
    撤销确认: 权.能撤销 && 已确认,
    删回款: !已确认,
    改汇率: !已确认,
  };
}
/** 回款行上「还欠凭证」「现金」的小标签（没有就 null） */
export const 没凭证字 = (项: 回款凭证项 | undefined): string | null => (!项?.已确认 ? null : 项.欠凭证 ? "凭证后补 · 还欠凭证" : 项.没凭证 === "cash" ? "现金，没有凭证" : 项.没凭证 === "later" ? "凭证后补" : 项.没凭证 === "platform" ? "平台结算，已查账" : null);
export const 确认字 = (项: 回款凭证项, 时刻字: (iso: string) => string): string => `财务已确认 · ${项.确认人 ?? "—"} · ${项.确认时刻 ? 时刻字(项.确认时刻) : "—"}`;
