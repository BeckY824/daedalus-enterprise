/**
 * 1217e 第 1 件 b：飞书单独发来的原件（没读出文字时）只有录音算有效；
 * png / mp4 / pdf 存成普通附件（tag 空）；压缩包里的、单发 .txt、没有「单发」标记的旧暂存照旧标「聊天记录」。
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { 事件取文字, 补取单发原件, type 飞书接口 } from "@/packs/feishu/lib/feishu-extract";
import { 挂附件们, 暂存附件们, 读暂存清单, type 挂依赖 } from "@/packs/feishu/lib/feishu-attach";
import { 附件认法, 无效沟通原因of, type 沟通附件 } from "@/lib/enterprise/tri-state-quota";
import { 没读出占位句 } from "@/lib/enterprise/feishu-raw-note";
import { 不收说明 } from "@/lib/attachment-rules";

let 根: string;
beforeEach(() => { 根 = fs.mkdtempSync(path.join(os.tmpdir(), "raw1217e-")); });
afterEach(() => fs.rmSync(根, { recursive: true, force: true }));
const ID = "inbound12345";
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 1]);
const mp4 = new Uint8Array([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70]);
const ogg = new Uint8Array([0x4f, 0x67, 0x67, 0x53, 0, 2]);
const 随便 = new Uint8Array([1, 2, 3, 4]);
const 事件 = (类型: string, 内容: object) => JSON.stringify({ event: { message: { message_id: "om_x1", message_type: 类型, content: JSON.stringify(内容) } } });
const 接口 = (资源: Record<string, Uint8Array | "过大" | null>): 飞书接口 => ({ 取消息: async () => [], 取资源: async (_m, key) => 资源[key] ?? null });
const 环 = (资源: Record<string, Uint8Array | "过大" | null>) => ({ 接口: 接口(资源), 识图: async () => null, 谁: async () => "我", 暂存: { 入站id: ID, 根 } });
type 存的 = { name: string; mime: string; tag: string | null };
const 依赖 = (): 挂依赖 & { 存过: 存的[] } => {
  const 存过: 存的[] = [];
  return { 存过, 认权: async () => null, 已有: async () => 0, 存: async (x) => { 存过.push({ name: x.name, mime: x.mime, tag: x.tag }); return { id: `a${存过.length}` }; } };
};

const 起 = new Date(0);
const 词 = Object.assign([], { 首条: { 起, 字: 10, 词: 5 } }) as never;
const 写入 = new Date(起.getTime() + 3600_000);
/** 挂完后：这一条（正文 = 占位句或补了字）按附件们判，null = 算有效 */
const 判 = (存过: 存的[], 正文: string) => {
  const 附: 沟通附件 = {};
  for (const a of 存过) 附[附件认法({ mime: a.mime, tag: a.tag })] = true;
  return 无效沟通原因of(正文, { 占位词: 词, 写入, 附件: 附 });
};
/** 单发原件：取文字 → 暂存 → 挂附件，返回挂上的附件们 */
async function 单发挂(类型: string, 内容: object, 资源: Record<string, Uint8Array | "过大" | null>) {
  const r = await 事件取文字(事件(类型, 内容), 环(资源));
  const 附 = r.ok ? r.单发附 ?? [] : r.附 ?? [];
  expect(附).toHaveLength(1);
  const d = 依赖();
  const 挂 = await 挂附件们("fu1", [附[0].序号], ID, d, 根);
  expect(挂.没存).toEqual([]);
  return d.存过;
}

describe("单发的 png / mp4 / pdf：普通附件，不算有效", () => {
  it("png（没读出字）", async () => {
    const 存 = await 单发挂("image", { image_key: "k1" }, { k1: png });
    expect(存[0]).toMatchObject({ mime: "image/png", tag: null });
    expect(判(存, 没读出占位句)).not.toBeNull();
  });
  it("mp4", async () => {
    const 存 = await 单发挂("media", { file_key: "m1", file_name: "a.mp4" }, { m1: mp4 });
    expect(存[0].tag).toBeNull();
    expect(判(存, 没读出占位句)).not.toBeNull();
  });
  it("pdf：真的挂上了（不被「沟通记录只收截图和录音」拦），tag 空，能下载的类型是 octet-stream", async () => {
    const 存 = await 单发挂("file", { file_key: "f1", file_name: "合同.pdf" }, { f1: pdf });
    expect(存).toEqual([{ name: "合同.pdf", mime: "application/octet-stream", tag: null }]);
    expect(判(存, 没读出占位句)).not.toBeNull();
  });
  it("别的文件（docx）也一样", async () => {
    const 存 = await 单发挂("file", { file_key: "f1", file_name: "报价.docx" }, { f1: 随便 });
    expect(存[0].tag).toBeNull();
    expect(判(存, 没读出占位句)).not.toBeNull();
  });
  it("同事补够字数后：图片算有效；普通文件仍不算（只有图片靠字数）", async () => {
    const 图 = await 单发挂("image", { image_key: "k1" }, { k1: png });
    expect(判(图, `${没读出占位句}\n客户周三来看场地，预算十万`)).toBeNull();
    expect(判(图, `${没读出占位句}\n好的`)).not.toBeNull();
  });
});

describe("单发的录音：算有效", () => {
  it("语音.opus（OggS 开头）：认成 audio/ogg", async () => {
    const 存 = await 单发挂("audio", { file_key: "a1" }, { a1: ogg });
    expect(存[0]).toEqual({ name: "语音.opus", mime: "audio/ogg", tag: null });
    expect(判(存, 没读出占位句)).toBeNull();
  });
  it(".opus 但不是 OggS 开头：不当录音", async () => {
    const 存 = await 单发挂("audio", { file_key: "a1" }, { a1: 随便 });
    expect(存[0].mime).toBe("application/octet-stream");
    expect(判(存, 没读出占位句)).not.toBeNull();
  });
  for (const [扩, mime] of [["mp3", "audio/mpeg"], ["m4a", "audio/mp4"], ["wav", "audio/wav"], ["aac", "audio/aac"], ["amr", "audio/amr"], ["ogg", "audio/ogg"]] as const) {
    it(`单发 .${扩} 文件：继续算有效`, async () => {
      const 存 = await 单发挂("file", { file_key: "f1", file_name: `录音.${扩}` }, { f1: 随便 });
      expect(存[0]).toEqual({ name: `录音.${扩}`, mime, tag: null });
      expect(判(存, 没读出占位句)).toBeNull();
    });
  }
});

describe("照旧的：压缩包里的、单发 .txt、没有标记的旧暂存", () => {
  it("单发 .txt：照旧标「聊天记录」，算有效", async () => {
    const r = await 事件取文字(事件("file", { file_key: "f1", file_name: "聊天.txt" }), 环({ f1: new TextEncoder().encode("你好") }));
    expect(r.ok).toBe(true);
    const d = 依赖();
    await 挂附件们("fu1", [0], ID, d, 根);
    expect(d.存过[0]).toMatchObject({ mime: "application/octet-stream", tag: "聊天记录" });
    expect(判(d.存过, 没读出占位句)).toBeNull();
  });
  it("没有「单发」标记的暂存（压缩包里的 / 更新前已暂存）：pdf、mp4、png 都照旧标「聊天记录」", async () => {
    暂存附件们(ID, [{ 类: "文件", 名: "合同.pdf", 字节: pdf }, { 类: "视频", 名: "a.mp4", 字节: mp4 }, { 类: "文件", 名: "语音.opus", 字节: ogg }], 根);
    expect(读暂存清单(ID, 根).some((x) => (x as { 单发?: boolean }).单发)).toBe(false);
    const d = 依赖();
    await 挂附件们("fu1", [0, 1, 2], ID, d, 根);
    expect(d.存过.map((x) => x.tag)).toEqual(["聊天记录", "聊天记录", "聊天记录"]);
    expect(d.存过.every((x) => x.mime === "application/octet-stream")).toBe(true);
    expect(判(d.存过, 没读出占位句)).toBeNull();
  });
});

describe("上线前收到、写入时才补取原件的那条路也一样", () => {
  it("补取 pdf / mp4 / opus：带单发标记，挂出来 tag 空；opus 认成录音", async () => {
    for (const [类型, 内容, 数据, 要算有效] of [
      ["file", { file_key: "f1", file_name: "合同.pdf" }, pdf, false],
      ["media", { file_key: "f1", file_name: "a.mp4" }, mp4, false],
      ["audio", { file_key: "f1" }, ogg, true],
    ] as const) {
      const 跟进 = `fu_${类型}`; // 同一入站、同一跟进的「已挂」记在进程里，换个跟进号
      const r = await 补取单发原件(事件(类型, 内容), 环({ f1: 数据 }));
      expect(r?.附).toHaveLength(1);
      expect(读暂存清单(ID, 根)[0]).toMatchObject({ 单发: true });
      const d = 依赖();
      await 挂附件们(跟进, [0], ID, d, 根);
      expect(d.存过[0].tag).toBeNull();
      expect(判(d.存过, 没读出占位句) === null).toBe(要算有效);
    }
  });
});

describe("网页上传的规矩不变", () => {
  it("沟通记录网页上传：pdf 不带类型仍被拒；选了「聊天记录」仍收", () => {
    expect(不收说明("合同.pdf", "application/pdf", { followUpId: "f" }, null)).toContain("不是图片或录音");
    expect(不收说明("合同.pdf", "application/pdf", { followUpId: "f" }, "聊天记录")).toBeNull();
    expect(不收说明("语音.opus", "application/octet-stream", { followUpId: "f" }, null)).toContain("不是图片或录音");
  });
});
