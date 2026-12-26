/**
 * 发票 PDF 取字（发票自动识别）：先取文字层（数电票多数有），没有的才取页面里嵌的那张扫描图交给 OCR。
 * 依赖 unpdf（MIT，自带 serverless 版 pdf.js，纯 JS，不要系统装软件；不用它的 renderPageAsImage，那要原生画布库）。
 *
 * PDF 是不可信文件，pdf.js 是同步重算：放主线程里 setTimeout 管不住（嵌套表单 PDF 能卡死整个服务）。
 * 所以解析整个放进单独的 worker 线程（pdf-worker.ts → ocr-server/pdf-worker.mjs），到时主线程 terminate：
 *   - 同时只跑 1 个，排不上就当「没认出」（发票文件错「忙」）
 *   - 限页数（5）、单图像素（pdf.js maxImageSize，解码前就拒）、文字量（条数 / 字数）、总时长
 *   - resourceLimits 管不到 ArrayBuffer（压缩炸弹、多张大图），所以主线程每 50 毫秒看一次线程的堆 + 外部内存，超线就 terminate
 * 解析失败一律抛 发票文件错，调用方当「没认出」，不崩。
 */
import { Worker, type WorkerOptions } from "node:worker_threads";
import path from "node:path";
import type { 文字块 } from "./fields";

export const 最多页 = 5;
export const 解析限时毫秒 = 10_000;
/** 解析线程的内存线（堆 + 外部内存，字节）：超了就掐。服务器 4 核 8G 上还跑着正式系统 */
export const 内存线字节 = 300 * 1024 * 1024;
const 看内存间隔毫秒 = 50;

export type 文件错码 = "页数太多" | "解析失败" | "超时" | "忙" | "超量";
export class 发票文件错 extends Error {
  constructor(话: string, readonly 码: 文件错码 = "解析失败") {
    super(话);
    this.name = "发票文件错";
  }
}

/**
 * 解析线程的路径；INVOICE_PDF_WORKER 给用例 / 排查用。
 * 起线程用 Reflect.construct(Worker, …)，不写 new Worker(线程路径())：Turbopack 会去解析 new Worker 的第一个参数，
 * 「环境变量 || 拼路径」它算不出，就当成仓库里任意文件，整个仓库扫进产物、构建报错（turbopackIgnore 对它没用，12-15 试过）。
 */
const 线程路径 = () => process.env.INVOICE_PDF_WORKER || path.join(process.cwd(), "ocr-server/pdf-worker.mjs");

/** 解析线程一起来就没了（文件不在 / 起来就退）：记一行，只写错误名，不带文件内容；管理员排查装包问题用 */
function 记起不来(e?: unknown) {
  console.error(`发票解析线程起不来：${e instanceof Error && e.name ? e.name : "提前退出"}`);
}

type 文件 = { 页数: number; 关: () => void; 取字: () => Promise<文字块[]>; 取图: (页?: number) => Promise<Uint8Array | null> };

/** 同时只解析 1 个 PDF（线程池里的识别不受它影响） */
let 占着 = false;
/** 只给用例读：占着没有 */
export const 解析占着吗 = () => 占着;

/**
 * 打开 PDF：超页数直接拒（传了 认前页数 的不拒，只认前那么多页，页数 仍回总页数）；文件头不对 / 加密 / 损坏 / 超时 / 超内存 / 排不上都抛 发票文件错 */
export async function 开PDF(字节: Uint8Array, 毫秒 = 解析限时毫秒, 内存线 = 内存线字节, 认前页数?: number): Promise<文件> {
  if (占着) throw new 发票文件错("PDF 解析忙", "忙");
  占着 = true;
  const 止点 = Date.now() + 毫秒;
  const 起点RSS = process.memoryUsage.rss();
  let w: Worker;
  try {
    w = Reflect.construct(Worker, [线程路径(), {
      // 字节复制一份再交出去（transfer），调用方的不动
      workerData: { 字节: new Uint8Array(字节), 认前: 认前页数 },
      resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 32, stackSizeMb: 4 },
    } satisfies WorkerOptions]);
  } catch (e) {
    占着 = false;
    记起不来(e);
    throw new 发票文件错("PDF 解析起不来");
  }
  let 关了 = false;
  let 收过头 = false;
  let 在等: { ok: (m: any) => void; no: (e: 发票文件错) => void } | null = null; // eslint-disable-line @typescript-eslint/no-explicit-any
  let 先到: any = null; // eslint-disable-line @typescript-eslint/no-explicit-any
  let 死因: 发票文件错 | null = null;
  const 关 = () => {
    if (关了) return;
    关了 = true;
    clearTimeout(限时表);
    clearInterval(内存表);
    占着 = false;
    void w.terminate();
  };
  const 掐 = (e: 发票文件错) => {
    死因 ??= e;
    const 等 = 在等;
    在等 = null;
    关();
    等?.no(e);
  };
  const 限时表 = setTimeout(() => 掐(new 发票文件错("PDF 解析超时", "超时")), Math.max(1, 止点 - Date.now()));
  限时表.unref?.();
  const 内存表 = setInterval(() => {
    // @types/node 还没写 getHeapStatistics（Node 22.16+ / 24 有）：没有的话降级看整个进程 RSS 比起点涨了多少
    const 堆 = (w as unknown as { getHeapStatistics?: () => Promise<{ used_heap_size: number; external_memory: number }> }).getHeapStatistics;
    if (!堆) { if (process.memoryUsage.rss() - 起点RSS > 内存线) 掐(new 发票文件错("PDF 解析占内存太多", "超量")); return; }
    堆.call(w).then((s) => {
      if (s.used_heap_size + s.external_memory > 内存线) 掐(new 发票文件错("PDF 解析占内存太多", "超量"));
    }).catch(() => undefined);
  }, 看内存间隔毫秒);
  内存表.unref?.();
  w.on("message", (m) => {
    收过头 = true;
    const 等 = 在等;
    if (!等) { 先到 = m; return; }
    在等 = null;
    等.ok(m);
  });
  w.on("error", (e) => { if (!收过头) 记起不来(e); 掐(new 发票文件错(e instanceof Error && /memory|heap/i.test(e.message) ? "PDF 解析占内存太多" : "PDF 打不开", /memory|heap/i.test((e as Error)?.message ?? "") ? "超量" : "解析失败")); });
  w.on("exit", () => { if (!收过头 && !死因) 记起不来(); 掐(new 发票文件错("PDF 解析线程退出")); });

  const 等一条 = () => new Promise<any>((ok, no) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    if (死因) return no(死因);
    if (先到) { const m = 先到; 先到 = null; return ok(m); }
    在等 = { ok, no };
  });

  try {
    const 头 = await 等一条();
    if (头.错 === "页数太多") throw new 发票文件错("页数太多", "页数太多");
    if (头.错 || !头.就绪) throw new 发票文件错("PDF 打不开");
    const 问 = async (做: "字" | "图", 页?: number) => {
      if (关了) throw 死因 ?? new 发票文件错("PDF 已关");
      const p = 等一条();
      w.postMessage({ id: 1, 做, 页 });
      const m = await p;
      if (m.错) throw new 发票文件错("PDF 解析失败");
      return m;
    };
    return {
      页数: 头.页数,
      关,
      async 取字() { return ((await 问("字")).块 ?? []) as 文字块[]; },
      async 取图(页 = 1) { const m = await 问("图", 页); return m.图 ? new Uint8Array(m.图) : null; },
    };
  } catch (e) {
    关();
    throw e instanceof 发票文件错 ? e : new 发票文件错("PDF 打不开");
  }
}
