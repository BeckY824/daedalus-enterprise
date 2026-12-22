/**
 * 发票识别（发票自动识别，E-1296 第 1 条）：文件字节 → 预填字段。
 *
 *   图片（JPEG / PNG / WebP）→ 本机 PaddleOCR（card-scan 那个线程池，由调用方传进来）→ 字段规则
 *   PDF → 先文字层；文字层认不出号码 / 金额（扫描件、没有文字层）→ 取第一页嵌的图 → 同图片
 *
 * 发票内容只在本进程内存里走：不发任何外部模型、不落盘、不打日志。认不出的字段留 null，不挡录入。
 */
import { 成行, 框转块, 认出了, 认字段, 金额核对提示, 像有两张票, 空字段, type 发票字段 } from "./fields";
import { 开PDF, 发票文件错 } from "./pdf";

export type 文件类型 = "pdf" | "jpeg" | "png" | "webp";

/** 按文件头认类型（不信文件名和 Content-Type）；认不出返回 null */
export function 认文件类型(b: Uint8Array): 文件类型 | null {
  const 头 = (...x: number[]) => x.every((v, i) => b[i] === v);
  if (b.length < 12) return null;
  if (头(0x25, 0x50, 0x44, 0x46)) return "pdf";
  if (头(0xff, 0xd8, 0xff)) return "jpeg";
  if (头(0x89, 0x50, 0x4e, 0x47)) return "png";
  if (头(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return "webp";
  return null;
}

export type 识别结果 = {
  来源: "文字层" | "图片识别" | "没认出";
  字段: 发票字段;
  /** 给财务看的一句话（没认出 / 文件里像有两张票；不含文件内容） */
  提示?: string;
  /** 大写和小写金额对不上 / 没读到大写时的一句（界面录金额时才摆） */
  金额提示?: string;
  /** PDF 解析排不上（同时只跑 1 个）：界面据此出「再识别一次」 */
  忙?: true;
};

export type 识别依赖 = {
  /** 图 → OCR 框（线程池的 认）；排太久 / 太忙抛 太忙，调用方接住 */
  认图: (图: Uint8Array, 信号?: AbortSignal) => Promise<{ poly?: unknown; text?: unknown }[]>;
};

export const 没认出话 = "没能自动识别，请手动填写";
export const 两张票话 = "文件里像有两张票，只认了第一张";

export async function 识别发票(字节: Uint8Array, 依赖: 识别依赖, 信号?: AbortSignal): Promise<识别结果> {
  const 类型 = 认文件类型(字节);
  if (!类型) return { 来源: "没认出", 字段: 空字段(), 提示: 没认出话 };
  const 认图片 = async (图: Uint8Array): Promise<识别结果> => {
    const 块们 = 框转块(await 依赖.认图(图, 信号));
    const 行们 = 成行(块们);
    const 字段 = 认字段(行们, 块们);
    const 金额提示 = 金额核对提示(行们);
    return 认出了(字段) || 金额提示 ? { 来源: "图片识别", 字段, ...(金额提示 ? { 金额提示 } : {}), ...(像有两张票(行们) ? { 提示: 两张票话 } : {}) } : { 来源: "没认出", 字段, 提示: 没认出话 };
  };
  if (类型 !== "pdf") return 认图片(字节);

  let 文件;
  try {
    文件 = await 开PDF(字节);
  } catch (e) {
    if (e instanceof 发票文件错) return { 来源: "没认出", 字段: 空字段(), 提示: e.码 === "页数太多" ? "PDF 页数太多，请手动填写" : e.码 === "忙" ? "识别的人多，请稍后再试，或手动填写" : 没认出话, ...(e.码 === "忙" ? { 忙: true as const } : {}) };
    throw e;
  }
  try {
    try {
      const 块们 = await 文件.取字();
      const 行们 = 成行(块们);
      const 字段 = 认字段(行们, 块们);
      const 金额提示 = 金额核对提示(行们);
      if (认出了(字段) || 金额提示) return { 来源: "文字层", 字段, ...(金额提示 ? { 金额提示 } : {}), ...(像有两张票(行们) ? { 提示: 两张票话 } : {}) };
    } catch { /* 没有文字层 / 取字失败：往下试扫描图 */ }
    let 图: Uint8Array | null = null;
    try { 图 = await 文件.取图(); } catch { /* 没有图 / 太大 / 解不开 */ }
    // 图取到手就关线程：识别（OCR）要等很久，别让解析线程和「同时只跑 1 个」的位置占到那时候
    文件.关();
    return 图 ? await 认图片(图) : { 来源: "没认出", 字段: 空字段(), 提示: 没认出话 };
  } finally {
    文件.关();
  }
}
