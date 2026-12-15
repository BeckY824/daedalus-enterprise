/** 发票 PDF 解析线程的用例帮手：把 pdf-worker.ts 打到 node_modules/.cache 下（sharp 要能往上找到），再把路径交给 INVOICE_PDF_WORKER */
import { build } from "esbuild";
import path from "node:path";
import zlib from "node:zlib";

export async function 备好解析线程(): Promise<string> {
  const 出 = path.join(process.cwd(), "node_modules/.cache/invoice-pdf-worker/pdf-worker.mjs");
  await build({
    entryPoints: [path.join(process.cwd(), "src/lib/invoice-ocr/pdf-worker.ts")],
    outfile: 出, bundle: true, format: "esm", platform: "node", target: "node22", minify: true, legalComments: "none", logLevel: "error",
    external: ["sharp"],
    banner: { js: 'import { createRequire as __r } from "node:module"; import { fileURLToPath as __p } from "node:url"; const require = __r(import.meta.url); const __filename = __p(import.meta.url); const __dirname = __p(new URL(".", import.meta.url));' },
  });
  process.env.INVOICE_PDF_WORKER = 出;
  return 出;
}

/** 手拼 PDF 的零件：objs[n] = 对象体（字符串或字节段）；返回完整 PDF 字节（没写 xref，pdf.js 会重建） */
export function 拼对象们(objs: Record<number, (string | Uint8Array)[]>, 根 = 1): Uint8Array {
  const 块: Buffer[] = [Buffer.from("%PDF-1.4\n", "latin1")];
  for (const [n, 体] of Object.entries(objs)) {
    块.push(Buffer.from(`${n} 0 obj\n`, "latin1"));
    for (const x of 体) 块.push(typeof x === "string" ? Buffer.from(x, "latin1") : Buffer.from(x));
    块.push(Buffer.from("\nendobj\n", "latin1"));
  }
  块.push(Buffer.from(`trailer\n<< /Size ${Object.keys(objs).length + 1} /Root ${根} 0 R >>\n%%EOF\n`, "latin1"));
  return new Uint8Array(Buffer.concat(块));
}
const 流 = (字典: string, 体: string | Uint8Array) => [`<< ${字典} /Length ${typeof 体 === "string" ? 体.length : 体.length} >>\nstream\n`, 体, "\nendstream"];

const 页头 = "<< /Type /Catalog /Pages 2 0 R >>";
const 页们 = (资源: string, 内容号: number) => ({ 1: [页头], 2: ["<< /Type /Pages /Kids [3 0 R] /Count 1 >>"], 3: [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << ${资源} >> /Contents ${内容号} 0 R >>`] });

/** 嵌套表单：第 k 层调第 k+1 层两次，共 层数 层（调用量 2^层数） */
export function 嵌套表单PDF(层数: number): Uint8Array {
  const 物: Record<number, (string | Uint8Array)[]> = { ...页们("/XObject << /F1 10 0 R >>", 4), 4: 流("", "/F1 Do") };
  for (let k = 1; k <= 层数; k++) {
    const 下 = k < 层数 ? `/XObject << /F${k + 1} ${10 + k} 0 R >>` : "";
    物[9 + k] = 流(`/Type /XObject /Subtype /Form /BBox [0 0 600 800] /Resources << ${下} >>`, k < 层数 ? `/F${k + 1} Do /F${k + 1} Do` : "0 0 1 1 re f");
  }
  return 拼对象们(物);
}

/** 文字炸弹：一页里 条数 条文字 */
export function 文字炸弹PDF(条数: number): Uint8Array {
  const 内容 = "BT /F1 8 Tf " + Array.from({ length: 条数 }, (_, i) => `1 0 0 1 ${10 + (i % 50)} ${10 + (i % 700)} Tm (word${i}) Tj`).join(" ") + " ET";
  return 拼对象们({ ...页们("/Font << /F1 5 0 R >>", 4), 4: 流("", 内容), 5: ["<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"] });
}

/** 多张大图：每张 宽×高 的全零 RGB，flate 压缩（几百 KB），pdf.js 解开要 宽×高×3 字节 */
export function 大图PDF(张数: number, 宽: number, 高: number): Uint8Array {
  const 压 = zlib.deflateSync(Buffer.alloc(宽 * 高 * 3), { level: 9 });
  const 物: Record<number, (string | Uint8Array)[]> = {
    ...页们(`/XObject << ${Array.from({ length: 张数 }, (_, i) => `/Im${i} ${10 + i} 0 R`).join(" ")} >>`, 4),
    4: 流("", Array.from({ length: 张数 }, (_, i) => `q 100 0 0 100 ${i * 10} 0 cm /Im${i} Do Q`).join(" ")),
  };
  for (let i = 0; i < 张数; i++) 物[10 + i] = 流(`/Type /XObject /Subtype /Image /Width ${宽} /Height ${高} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode`, 压);
  return 拼对象们(物);
}

/** 压缩炸弹：页面内容流 = 字节数 个 0，连压两层（FlateDecode FlateDecode） */
export function 压缩炸弹PDF(字节数: number): Uint8Array {
  const 一层 = zlib.deflateSync(Buffer.alloc(字节数), { level: 9 });
  const 两层 = zlib.deflateSync(一层, { level: 9 });
  return 拼对象们({ ...页们("", 4), 4: 流("/Filter [/FlateDecode /FlateDecode]", 两层) });
}

/**
 * 文字层 PDF（可写中文）：每块文字一条，简单字体 + ToUnicode 表（不嵌字体，pdf.js 取字走 ToUnicode）。
 * 用来造「购 / 买 / 方 / 信 / 息 一字一块」这类版式，走真解析线程取字。y 向下为正（页高 800）。
 */
export function 文字层PDF(项们: { text: string; x: number; y: number; size?: number }[]): Uint8Array {
  const 字表 = [...new Set(项们.flatMap((i) => [...i.text]))];
  if (字表.length > 250) throw new Error("字太多");
  const 码 = new Map(字表.map((c, i) => [c, i + 1]));
  const hex2 = (n: number) => n.toString(16).padStart(2, "0");
  const 内容 = "BT\n" + 项们.map((i) => `/F1 ${i.size ?? 12} Tf 1 0 0 1 ${i.x} ${800 - i.y} Tm <${[...i.text].map((c) => hex2(码.get(c)!)).join("")}> Tj`).join("\n") + "\nET";
  const cmap = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /Adobe-Identity-UCS def /CMapType 2 def 1 begincodespacerange <00> <FF> endcodespacerange ${字表.length} beginbfchar\n`
    + 字表.map((c) => `<${hex2(码.get(c)!)}> <${c.codePointAt(0)!.toString(16).padStart(4, "0")}>`).join("\n") + "\nendbfchar endcmap CMapName currentdict /CMap defineresource pop end end";
  return 拼对象们({
    ...页们("/Font << /F1 5 0 R >>", 4), 4: 流("", 内容),
    5: [`<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /FirstChar 1 /LastChar ${字表.length} /Widths [${字表.map(() => 600).join(" ")}] /ToUnicode 6 0 R >>`],
    6: 流("", cmap),
  });
}
