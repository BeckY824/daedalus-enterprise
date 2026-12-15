/**
 * 发票 PDF 取字（发票自动识别）：先取文字层（数电票多数有），没有的才取页面里嵌的那张扫描图交给 OCR。
 * 依赖 unpdf（MIT，自带 serverless 版 pdf.js，纯 JS，不要系统装软件；不用它的 renderPageAsImage，那要原生画布库）。
 *
 * PDF 是不可信文件：限页数（只看前 几页）、限图片像素、限时；解析失败一律抛 发票文件错，调用方当「没认出」，不崩。
 */
import sharp from "sharp";
import type { 文字块 } from "./fields";

export const 最多页 = 5;
export const 最多像素 = 25_000_000;
export const 解析限时毫秒 = 10_000;

export class 发票文件错 extends Error {
  constructor(话: string, readonly 码: "页数太多" | "解析失败" | "超时" = "解析失败") {
    super(话);
    this.name = "发票文件错";
  }
}

function 限时<T>(p: Promise<T>, 毫秒: number): Promise<T> {
  let 表: ReturnType<typeof setTimeout>;
  return Promise.race([
    p,
    new Promise<never>((_, no) => { 表 = setTimeout(() => no(new 发票文件错("PDF 解析超时", "超时")), 毫秒); 表.unref?.(); }),
  ]).finally(() => clearTimeout(表));
}

type 文件 = { 页数: number; 关: () => void; 取字: () => Promise<文字块[]>; 取图: () => Promise<Uint8Array | null> };

/** 打开 PDF：超页数直接拒；文件头不对 / 加密 / 损坏都抛 发票文件错 */
export async function 开PDF(字节: Uint8Array, 毫秒 = 解析限时毫秒): Promise<文件> {
  try {
    const { getDocumentProxy, extractTextItems, extractImages } = await import("unpdf");
    // pdf.js 会接管传入的 buffer，复制一份免得动到调用方的
    const 文档 = await 限时(getDocumentProxy(new Uint8Array(字节)), 毫秒);
    if (文档.numPages > 最多页) { void 文档.loadingTask.destroy(); throw new 发票文件错("页数太多", "页数太多"); }
    return {
      页数: 文档.numPages,
      关: () => { void 文档.loadingTask.destroy().catch(() => undefined); },
      async 取字() {
        const { items } = await 限时(extractTextItems(文档), 毫秒);
        // 每页的 y 往下叠一段，行不会跨页并到一起
        const 出: 文字块[] = [];
        items.forEach((页, i) => {
          for (const it of 页) {
            if (!it.str.trim()) continue;
            出.push({ text: it.str, x: it.x, y: i * 100_000 - it.y, h: it.height || it.fontSize || 10 });
          }
        });
        return 出;
      },
      /** 第一页里最大的一张图（扫描件通常整页就是一张图），转成 PNG；没有 / 太大返回 null */
      async 取图() {
        const 图们 = await 限时(extractImages(文档, 1, { format: "rgba" }), 毫秒);
        const 好 = 图们.filter((x) => x.width > 0 && x.height > 0 && x.width * x.height <= 最多像素 && x.data.length === x.width * x.height * 4);
        好.sort((a, b) => b.width * b.height - a.width * a.height);
        const 最大 = 好[0];
        if (!最大) return null;
        return new Uint8Array(await sharp(最大.data, { raw: { width: 最大.width, height: 最大.height, channels: 4 } }).flatten({ background: { r: 255, g: 255, b: 255 } }).png().toBuffer());
      },
    };
  } catch (e) {
    if (e instanceof 发票文件错) throw e;
    throw new 发票文件错("PDF 打不开");
  }
}
