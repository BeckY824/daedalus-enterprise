/**
 * 发票 PDF 解析线程（发票自动识别）：unpdf（pdf.js）在这里算，主线程只收结果。
 * PDF 是不可信文件，pdf.js 是同步重算，放主线程里 setTimeout 管不住：卡死整个服务。放在线程里，主线程到时 terminate 就断。
 *
 * 由 scripts/build-ocr.mjs 用 esbuild 打成 ocr-server/pdf-worker.mjs（unpdf 打进去、sharp 外置），pdf.ts 按路径起。
 * 协议：workerData = { 字节, 认前? }；先回 { 就绪, 页数 } 或 { 错 }；再按 { id, 做: "字" | "图", 页? } 一问一答。
 * 不传 认前（发票）：超过 最多页 直接拒；传了（合同）：超过的不拒，只认前 认前 页。
 * 文件只在内存里：不落盘、不打日志。
 */
import { parentPort, workerData } from "node:worker_threads";
import sharp from "sharp";
import { getDocumentProxy, extractImages } from "unpdf";

const 最多页 = 5;
/** 单张图解码前就拒（pdf.js 的 maxImageSize）：约 4000×3250，A4 300dpi 扫描约 870 万、略大的整页扫描也放得下 */
const 单图最多像素 = 13_000_000;
/** 文字量上限：条数和字数，超了就停（不把整份文字层读进内存） */
const 最多条 = 20_000;
const 最多字 = 200_000;
/** 图片总量上限：一页里所有图加起来 */
const 图总像素 = 24_000_000;

const 回 = (m: unknown) => parentPort!.postMessage(m);
const { 字节, 认前 } = workerData as { 字节: Uint8Array; 认前?: number };
/** 认到第几页为止（开好文档后定） */
let 末页 = 0;

type 文档 = Awaited<ReturnType<typeof getDocumentProxy>>;
let 文: 文档 | null = null;

async function 开() {
  try {
    文 = await getDocumentProxy(字节, { maxImageSize: 单图最多像素, isEvalSupported: false, disableFontFace: true, useSystemFonts: false, verbosity: 0 } as never);
    if (!认前 && 文.numPages > 最多页) { 回({ 错: "页数太多" }); return; }
    末页 = Math.min(文.numPages, 认前 || 最多页);
    回({ 就绪: true, 页数: 文.numPages });
  } catch {
    回({ 错: "打不开" });
  }
}

async function 取字() {
  const 出: { text: string; x: number; y: number; h: number }[] = [];
  let 字数 = 0;
  let 满 = false;
  for (let p = 1; p <= 末页 && !满; p++) {
    const 页 = await 文!.getPage(p);
    const 读 = 页.streamTextContent().getReader();
    for (;;) {
      const { done, value } = await 读.read();
      if (done) break;
      for (const it of value.items as { str?: string; transform: number[]; height?: number }[]) {
        if (typeof it.str !== "string" || !it.str.trim()) continue;
        出.push({ text: it.str, x: it.transform[4], y: (p - 1) * 100_000 - it.transform[5], h: it.height || Math.hypot(it.transform[2], it.transform[3]) || 10 });
        字数 += it.str.length;
        if (出.length >= 最多条 || 字数 >= 最多字) { 满 = true; break; }
      }
      if (满) { await 读.cancel().catch(() => undefined); break; }
    }
  }
  回({ id: 0, 块: 出, 满 });
}

async function 取图(页: number) {
  if (页 > 末页) { 回({ id: 0, 图: null }); return; }
  // 一次只取一页；单图超限的 pdf.js 不解码（maxImageSize），解出来之后再按总量和每张的像素复核
  const 图们 = await extractImages(文!, 页, { format: "rgba" });
  let 总 = 0;
  const 好 = 图们.filter((x) => x.width > 0 && x.height > 0 && x.width * x.height <= 单图最多像素 && x.data.length === x.width * x.height * 4);
  for (const x of 好) 总 += x.width * x.height;
  if (总 > 图总像素) { 回({ id: 0, 图: null, 提示: "图太多" }); return; }
  好.sort((a, b) => b.width * b.height - a.width * a.height);
  const 最大 = 好[0];
  if (!最大) { 回({ id: 0, 图: null }); return; }
  const png = await sharp(最大.data, { raw: { width: 最大.width, height: 最大.height, channels: 4 } }).flatten({ background: { r: 255, g: 255, b: 255 } }).png().toBuffer();
  回({ id: 0, 图: new Uint8Array(png) });
}

await 开();
parentPort!.on("message", (m: { id: number; 做: "字" | "图"; 页?: number }) => {
  const 做 = m.做 === "字" ? 取字() : 取图(m.页 ?? 1);
  void 做.catch(() => 回({ 错: "解析失败" }));
});
