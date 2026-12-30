/**
 * 发票识别主流程 + 接口（E-1296 第 1 条）：PDF 文字层 / 扫描 PDF 取图 / 图片 / 坏文件，接口的权限、开关、限额。
 * PDF 在用例里手拼（ASCII 文字层、嵌 JPEG 的扫描页），OCR 用替身；真模型识别率要等真样票到了再测。
 */
import { describe, expect, it, vi, beforeEach, beforeAll } from "vitest";
import { 备好解析线程 } from "./helpers/invoice-pdf-worker";
import sharp from "sharp";
import { NextResponse } from "next/server";
import { 识别发票 } from "@/packs/finance/lib/invoice-ocr/recognize";
import { 认文件类型 } from "@/lib/file-ocr/file-type";
import { 处理发票识别, 重置并发, 最大字节, type 处理依赖 } from "@/packs/finance/lib/invoice-ocr/handle";
import { 开PDF, 最多页, 解析占着吗 } from "@/lib/file-ocr/pdf";

/** 手拼 PDF：每页一个内容流；图页再带一张 JPEG */
function 拼PDF(页们: { 字?: string[]; jpeg?: Uint8Array; w?: number; h?: number }[]): Uint8Array {
  const 块: Uint8Array[] = [];
  const 偏: number[] = [];
  let 长 = 0;
  const 写 = (x: string | Uint8Array) => { const b = typeof x === "string" ? Buffer.from(x, "latin1") : x; 块.push(b); 长 += b.length; };
  const 物 = (n: number, 体: string | (string | Uint8Array)[]) => { 偏[n] = 长; 写(`${n} 0 obj\n`); for (const x of Array.isArray(体) ? 体 : [体]) 写(x); 写("\nendobj\n"); };
  写("%PDF-1.4\n");
  const 页号 = 页们.map((_, i) => 4 + i * 3);
  物(1, "<< /Type /Catalog /Pages 2 0 R >>");
  物(2, `<< /Type /Pages /Kids [${页号.map((n) => `${n} 0 R`).join(" ")}] /Count ${页们.length} >>`);
  物(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  页们.forEach((页, i) => {
    const n = 页号[i];
    物(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 800] /Resources << /Font << /F1 3 0 R >> ${页.jpeg ? `/XObject << /Im0 ${n + 2} 0 R >>` : ""} >> /Contents ${n + 1} 0 R >>`);
    const 流 = (页.字 ?? []).map((t, k) => `BT /F1 12 Tf 40 ${760 - k * 20} Td (${t.replace(/[()\\]/g, "")}) Tj ET`).join("\n") + (页.jpeg ? "\nq 500 0 0 700 50 50 cm /Im0 Do Q" : "");
    物(n + 1, `<< /Length ${流.length} >>\nstream\n${流}\nendstream`);
    if (页.jpeg) 物(n + 2, [`<< /Type /XObject /Subtype /Image /Width ${页.w} /Height ${页.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${页.jpeg.length} >>\nstream\n`, 页.jpeg, "\nendstream"]);
    else 物(n + 2, "<< >>");
  });
  const 总 = 4 + 页们.length * 3;
  const xref = 长;
  写(`xref\n0 ${总}\n0000000000 65535 f \n`);
  for (let n = 1; n < 总; n++) 写(`${String(偏[n] ?? 0).padStart(10, "0")} 00000 n \n`);
  写(`trailer\n<< /Size ${总} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Uint8Array(Buffer.concat(块));
}

beforeAll(async () => { await 备好解析线程(); }, 60_000);

const 假图 = async () => new Uint8Array(await sharp({ create: { width: 120, height: 160, channels: 3, background: "#ffffff" } }).jpeg().toBuffer());
const 假框 = (t: string, y: number) => ({ poly: [[10, y], [200, y], [200, y + 14], [10, y + 14]], text: t });
const OCR框们 = [假框("发票号码：25317000000087654321", 10), 假框("价税合计（大写）壹佰圆整（小写）¥100.00", 40)];

describe("认文件类型：按文件头，不信扩展名", () => {
  it("PDF / JPEG / PNG / WebP，其余 null", async () => {
    expect(认文件类型(拼PDF([{ 字: ["a"] }]))).toBe("pdf");
    expect(认文件类型(await 假图())).toBe("jpeg");
    expect(认文件类型(new Uint8Array(await sharp({ create: { width: 4, height: 4, channels: 3, background: "#fff" } }).png().toBuffer()))).toBe("png");
    expect(认文件类型(new Uint8Array(await sharp({ create: { width: 4, height: 4, channels: 3, background: "#fff" } }).webp().toBuffer()))).toBe("webp");
    expect(认文件类型(new TextEncoder().encode("MZ 这是一个可执行文件头 hello"))).toBeNull();
    expect(认文件类型(new Uint8Array(3))).toBeNull();
  });
});

describe("识别发票", () => {
  const 不该调 = vi.fn(async () => { throw new Error("不该走 OCR"); });
  it("有文字层的 PDF：走文字层，不调 OCR", async () => {
    const pdf = 拼PDF([{ 字: ["Invoice", "Invoice No. 00123456", "Total Amount USD 88.50"] }]);
    const t = await 开PDF(pdf);
    expect((await t.取字()).map((b) => b.text).join(" ")).toContain("00123456");
    t.关();
    const r = await 识别发票(pdf, { 认图: 不该调 });
    expect(r.来源).toBe("文字层");
    expect(r.字段.发票号码).toBe("00123456");
    expect(不该调).not.toHaveBeenCalled();
  });
  it("12-15 复核 2：PDF 解析排不上（忙）→ 结果带 忙: true（界面据此出「再识别一次」）；别的没认出不带", async () => {
    const pdf = 拼PDF([{ 字: ["Invoice No. 00123456"] }]);
    const 占 = await 开PDF(pdf);
    try {
      const r = await 识别发票(pdf, { 认图: 不该调 });
      expect(r).toMatchObject({ 来源: "没认出", 忙: true });
      expect(r.提示).toContain("请稍后再试");
    } finally { 占.关(); }
    const 坏 = await 识别发票(new TextEncoder().encode("%PDF-1.4 坏的"), { 认图: 不该调 });
    expect(坏.忙).toBeUndefined();
  });
  it("取完图就关解析线程：OCR 还在跑时，解析的位置已经还回来了", async () => {
    let 占着 = true;
    const 认图 = vi.fn(async () => { 占着 = 解析占着吗(); return OCR框们; });
    await 识别发票(拼PDF([{ jpeg: await 假图(), w: 120, h: 160 }]), { 认图 });
    expect(认图).toHaveBeenCalledTimes(1);
    expect(占着).toBe(false);
  });
  it("解析线程起不来（文件不在）：记一行 发票解析线程起不来 + 错误名，不带文件内容，按没认出回", async () => {
    const 旧 = process.env.INVOICE_PDF_WORKER;
    process.env.INVOICE_PDF_WORKER = "/不存在的路径/pdf-worker.mjs";
    const 记 = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const r = await 识别发票(拼PDF([{ 字: ["Invoice No. 00123456"] }]), { 认图: 不该调 });
      expect(r.来源).toBe("没认出");
      expect(记).toHaveBeenCalledTimes(1);
      const 话 = String(记.mock.calls[0][0]);
      expect(话).toMatch(/^发票解析线程起不来：\S+$/);
      expect(话).not.toContain("00123456");
      expect(解析占着吗()).toBe(false);
    } finally {
      记.mockRestore();
      if (旧 === undefined) delete process.env.INVOICE_PDF_WORKER; else process.env.INVOICE_PDF_WORKER = 旧;
    }
  });
  it("扫描 PDF（没有文字层、整页一张图）：取图 → OCR → 字段", async () => {
    const 认图 = vi.fn(async (图: Uint8Array) => { expect(认文件类型(图)).toBe("png"); return OCR框们; });
    const r = await 识别发票(拼PDF([{ jpeg: await 假图(), w: 120, h: 160 }]), { 认图 });
    expect(认图).toHaveBeenCalledTimes(1);
    expect(r.来源).toBe("图片识别");
    expect(r.字段).toMatchObject({ 发票号码: "25317000000087654321", 金额: 100, 币种: "CNY" });
  });
  it("图片：直接 OCR；OCR 啥也没认出 → 没认出（带提示，字段全空）", async () => {
    const 图 = await 假图();
    expect((await 识别发票(图, { 认图: async () => OCR框们 })).来源).toBe("图片识别");
    const 空 = await 识别发票(图, { 认图: async () => [假框("你好", 10)] });
    expect(空.来源).toBe("没认出");
    expect(空.提示).toBeTruthy();
  });
  it("坏文件 / 超页数 / 没文字没图的 PDF / 乱字节：都是没认出，不抛", async () => {
    const d = { 认图: 不该调 };
    for (const 坏 of [new TextEncoder().encode("%PDF-1.4 这不是一个真的 pdf 文件内容"), 拼PDF(Array.from({ length: 最多页 + 1 }, () => ({ 字: ["x"] }))), 拼PDF([{ 字: [] }]), new Uint8Array(100).fill(7)]) {
      const r = await 识别发票(坏, d);
      expect(r.来源).toBe("没认出");
    }
    expect((await 识别发票(拼PDF(Array.from({ length: 最多页 + 1 }, () => ({ 字: ["x"] }))), d)).提示).toContain("页数");
  });
});

describe("接口 处理发票识别", () => {
  beforeEach(() => 重置并发());
  const 请求 = (体: Uint8Array | null, 头: Record<string, string> = {}) =>
    new Request("http://x/api/invoice/ocr", { method: "POST", body: 体 as BodyInit | null, headers: 头 });
  const 依 = (改: Partial<处理依赖> = {}): 处理依赖 => ({
    开着: () => true,
    认人: async () => ({ id: "u1" }),
    能录: async () => true,
    记一次: () => true,
    识别依赖: { 认图: async () => OCR框们 },
    是太忙: (e) => (e as Error)?.name === "太忙",
    ...改,
  });
  it("开关关着 / 不是企业版：404，连登录都不问", async () => {
    const 认人 = vi.fn(async () => ({ id: "u1" }));
    expect((await 处理发票识别(请求(await 假图()), 依({ 开着: () => false, 认人 }))).status).toBe(404);
    expect(认人).not.toHaveBeenCalled();
  });
  it("没登录 / 切换视图：用认人给的响应；不是财务：403", async () => {
    expect((await 处理发票识别(请求(await 假图()), 依({ 认人: async () => NextResponse.json({}, { status: 401 }) }))).status).toBe(401);
    expect((await 处理发票识别(请求(await 假图()), 依({ 能录: async () => false }))).status).toBe(403);
  });
  it("正常：200 + 字段", async () => {
    const r = await 处理发票识别(请求(await 假图()), 依());
    const j = await r.json();
    expect(r.status).toBe(200);
    expect(j).toMatchObject({ ok: true, 来源: "图片识别", 字段: { 发票号码: "25317000000087654321", 金额: 100 } });
  });
  it("空 / 超大（声明的和实际的）→ 413；不是图片也不是 PDF → 415；限次 → 429", async () => {
    expect((await 处理发票识别(请求(null), 依())).status).toBe(413);
    expect((await 处理发票识别(请求(await 假图(), { "content-length": String(最大字节 + 1) }), 依())).status).toBe(413);
    expect((await 处理发票识别(请求(new Uint8Array(最大字节 + 10).fill(1)), 依())).status).toBe(413);
    expect((await 处理发票识别(请求(new TextEncoder().encode("MZ not an image at all")), 依())).status).toBe(415);
    expect((await 处理发票识别(请求(await 假图()), 依({ 记一次: () => false }))).status).toBe(429);
  });
  it("同时识别最多 2 张，第 3 张 429；结束后位置还回来", async () => {
    let 放: () => void = () => undefined;
    const 卡 = new Promise<void>((ok) => { 放 = ok; });
    const 图 = await 假图();
    const d = 依({ 识别依赖: { 认图: async () => { await 卡; return OCR框们; } } });
    const 甲 = 处理发票识别(请求(图), d);
    const 乙 = 处理发票识别(请求(图), d);
    await new Promise((r) => setTimeout(r, 20));
    expect((await 处理发票识别(请求(图), d)).status).toBe(429);
    放();
    expect([(await 甲).status, (await 乙).status]).toEqual([200, 200]);
    expect((await 处理发票识别(请求(图), d)).status).toBe(200);
  });
  it("识别池太忙 / 线程挂了：200 + 没认出（不挡录入），太忙带 忙 标记", async () => {
    const 忙 = Object.assign(new Error("排队的太多"), { name: "太忙" });
    const j1 = await (await 处理发票识别(请求(await 假图()), 依({ 识别依赖: { 认图: async () => { throw 忙; } } }))).json();
    expect(j1).toMatchObject({ ok: true, 来源: "没认出", 忙: true });
    const j2 = await (await 处理发票识别(请求(await 假图()), 依({ 识别依赖: { 认图: async () => { throw new Error("识别超时"); } } }))).json();
    expect(j2).toMatchObject({ ok: true, 来源: "没认出" });
    expect(j2.忙).toBeUndefined();
  });
});

describe("守卫：发票内容不出本机", () => {
  it("识别代码和接口不引 ai-call、不 fetch、不写盘、不打日志", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const 文件们 = ["src/packs/finance/lib/invoice-ocr/fields.ts", "src/lib/file-ocr/pdf.ts", "src/lib/file-ocr/pdf-worker.ts", "src/lib/file-ocr/blocks.ts", "src/lib/file-ocr/currency.ts", "src/lib/file-ocr/daxie.ts", "src/lib/file-ocr/file-type.ts", "src/packs/finance/lib/invoice-ocr/recognize.ts", "src/packs/finance/lib/invoice-ocr/handle.ts", "src/app/api/invoice/ocr/route.ts"];
    for (const f of 文件们) {
      const 码 = fs.readFileSync(path.join(process.cwd(), f), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "").replace(/console\.error\(`发票解析线程起不来：\$\{[^`]*`\)/, ""); // 唯一允许的一行：解析线程起不来时记错误名（不带文件内容）
      expect(码, f).not.toMatch(/ai-call|\bfetch\s*\(|writeFile|appendFile|console\.|https?:\/\//);
    }
  });
});
