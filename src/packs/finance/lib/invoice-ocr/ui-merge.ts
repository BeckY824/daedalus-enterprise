/**
 * 发票识别结果 → 录入表单的合并规矩（纯函数，界面和用例共用）。
 * 只填空着的格子；财务动过的格子（含改完又清空）永远以财务的为准；换文件时系统上次填的、财务没动过的清掉重填。
 */
import type { 发票字段 } from "@/packs/finance/lib/invoice-ocr/fields";

export type 格 = "号" | "数" | "币" | "日";
export type 草稿格 = { 号: string; 数: number | null; 币: string; 日: string | null };
export const 格名: Record<格, string> = { 号: "发票号码", 数: "发票金额（价税合计）", 币: "币种", 日: "开票日期" };

/** 本次表单里摆着的格子（口径 ① 不录金额时没有金额格） */
export const 摆着的格 = (录金额: boolean): 格[] => (录金额 ? ["号", "数", "币", "日"] : ["号", "币", "日"]);

const 是真日期 = (s: string): boolean => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
};

/** 接口回的字段 → 能直接填进表单的值（认不出 / 不合格式的不给） */
export function 认出的值(字段: 发票字段, 录金额: boolean, 是币种: (c: string) => boolean): Partial<{ 号: string; 数: number; 币: string; 日: string }> {
  const 出: Partial<{ 号: string; 数: number; 币: string; 日: string }> = {};
  const 号 = typeof 字段.发票号码 === "string" ? 字段.发票号码.trim() : "";
  if (号) 出.号 = 号.slice(0, 40);
  if (录金额 && typeof 字段.金额 === "number" && Number.isFinite(字段.金额) && 字段.金额 > 0 && 字段.金额 <= 1e12) 出.数 = Math.round(字段.金额 * 100) / 100;
  if (typeof 字段.币种 === "string" && 是币种(字段.币种)) 出.币 = 字段.币种;
  if (typeof 字段.开票日期 === "string" && 是真日期(字段.开票日期)) 出.日 = 字段.开票日期;
  return 出;
}

const 空着 = (d: 草稿格, k: 格): boolean => (k === "号" ? !d.号.trim() : k === "数" ? d.数 == null : k === "日" ? !d.日 : false);

/** 换文件：系统上次填的、财务没动过的格子清回空（币种回默认）；返回新草稿 */
export function 清上次(当前: 草稿格, 系统填: Set<格>, 默认币: string): 草稿格 {
  const 出 = { ...当前 };
  for (const k of 系统填) {
    if (k === "号") 出.号 = "";
    else if (k === "数") 出.数 = null;
    else if (k === "日") 出.日 = null;
    else 出.币 = 默认币;
  }
  return 出;
}

/** 把认出来的填进去：只填空着的、财务没动过的；币种没有「空」，只看财务动没动过。返回新草稿 + 这次系统填了哪几格 */
export function 填进去(当前: 草稿格, 认出: Partial<{ 号: string; 数: number; 币: string; 日: string }>, 动过: Set<格>): { 草稿: 草稿格; 填了: 格[] } {
  const 草稿 = { ...当前 };
  const 填了: 格[] = [];
  for (const k of ["号", "数", "币", "日"] as 格[]) {
    const v = 认出[k];
    if (v == null || 动过.has(k) || !空着(草稿, k) && k !== "币") continue;
    if (k === "号") 草稿.号 = v as string;
    else if (k === "数") 草稿.数 = v as number;
    else if (k === "币") 草稿.币 = v as string;
    else 草稿.日 = v as string;
    填了.push(k);
  }
  return { 草稿, 填了 };
}

/** 币种没认出时的那一句：格子里已经是默认币种，财务直接保存会存错，所以只说「先按 X，请核对」，不叫手填 */
export const 币没认出话 = (默认币: string): string => `币种没认出，先按${默认币 === "CNY" ? "人民币" : 默认币}，请核对`;

/** 上方那一句：认出了几样、哪几样没认出请手填；币种没认出另说一句（格子里已有默认币）；全没认出 = 固定一句 */
export function 认出说明(认出: 格[], 摆着: 格[], 默认币 = "CNY"): string {
  const 认 = 摆着.filter((k) => 认出.includes(k));
  const 没 = 摆着.filter((k) => !认出.includes(k) && k !== "币");
  const 币没 = 摆着.includes("币") && !认出.includes("币");
  if (!认.length) return "没认出来，请手动填写";
  const 前 = !没.length ? `认出了 ${认.length} 样：${认.map((k) => 格名[k]).join("、")}，请逐格核对` : `认出了 ${认.length} 样：${认.map((k) => 格名[k]).join("、")}；没认出：${没.map((k) => 格名[k]).join("、")}，请手填`;
  return 币没 ? `${前}。${币没认出话(默认币)}` : 前;
}

/** 接口对「认不出」统一回的那句（packs/finance/lib/invoice-ocr/recognize.ts 的 没认出话，要一致）：界面遇到别的提示（页数太多等）就原样给财务看 */
export const 通用没认出提示 = "没能自动识别，请手动填写";

/** 文件太大识别不了（图片缩不了 / PDF 超 5 MB / 接口回 413）：不识别，文件留着照传 */
export const 太大不识别话 = "太大，没法自动识别，请手填；保存后仍会作为附件上传";
/** 超过附件上限（20 MB）：文件去掉 */
export const 超附件上限话 = "文件超过 20 MB，附件也传不了，请换一张或压缩后再选";

/** 手填和识别不一致：只提示，格子不动。只看这次没被系统填进去的格（财务填过 / 动过的）；认出来的值和格里现有的不一样才说 */
export function 不一致话(认出: Partial<{ 号: string; 数: number; 币: string; 日: string }>, 当前: 草稿格, 填了: 格[], 摆着: 格[]): string[] {
  const 名: Record<格, string> = { 号: "发票号码", 数: "金额", 币: "币种", 日: "开票日期" };
  const 出: string[] = [];
  for (const k of 摆着) {
    const v = 认出[k];
    if (v == null || 填了.includes(k)) continue;
    const 现 = k === "号" ? 当前.号.trim() : k === "数" ? 当前.数 : k === "币" ? 当前.币 : 当前.日;
    if (k === "数" ? 现 == null || 现 === v : 现 === v || 现 === "" || 现 == null) continue;
    出.push(`票上认出的${名[k]}是 ${k === "数" ? (v as number).toFixed(2) : v}，和您填的不一样`);
  }
  return 出;
}

/** 从「上传附件」带来的发票读不出（格式 / 内容不收）：文件不清，照常存 */
export const 附件读不出话 = "这张读不出来，请手动填；文件会照常存";

/** 接口失败的话：都只提示，不挡手填 */
export function 失败话(状态: number | "断网" | "超时"): string {
  if (状态 === 403) return "你没有识别发票的权限，请手动填写";
  if (状态 === 413) return 太大不识别话;
  if (状态 === 415) return "只能识别图片（JPG / PNG / WebP）或 PDF，请换一张或手动填写";
  if (状态 === 429) return "识别得太快或识别的人多，请稍后再试，也可以手动填写";
  if (状态 === "断网") return "网络断了，没识别成，请手动填写";
  if (状态 === "超时") return "识别太久没回，已停止，请手动填写";
  return "识别没成功，请手动填写";
}
