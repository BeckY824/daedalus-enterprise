import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { 暂存附件们, 读暂存清单, 清暂存, 清过期暂存, 挂附件们, 定类型, 暂存保留毫秒, type 挂依赖 } from "@/packs/feishu/lib/feishu-attach";

let 根: string;
beforeEach(() => { 根 = fs.mkdtempSync(path.join(os.tmpdir(), "stage-")); });
afterEach(() => fs.rmSync(根, { recursive: true, force: true }));
const jpg = new Uint8Array([0xff, 0xd8, 1, 2]);
const ID = "inbound12345";
const 依赖 = (改: Partial<挂依赖> = {}): 挂依赖 & { 存过: { name: string; mime: string; tag: string | null }[] } => {
  const 存过: { name: string; mime: string; tag: string | null }[] = [];
  return { 认权: async () => null, 已有: async () => 0, 存: async (x) => { 存过.push({ name: x.name, mime: x.mime, tag: x.tag }); return { id: `a${存过.length}` }; }, ...改, 存过 };
};

describe("暂存", () => {
  it("0600 / 0700，文件名只用序号，路径里不出现原名", () => {
    暂存附件们(ID, [{ 类: "图片", 名: "../../evil.jpg", 字节: jpg }], 根);
    expect(fs.statSync(path.join(根, ID)).mode & 0o777).toBe(0o700);
    expect(fs.statSync(path.join(根, ID, "0")).mode & 0o777).toBe(0o600);
    expect(fs.readdirSync(path.join(根, ID)).sort()).toEqual(["0", "manifest.json"]);
    expect(读暂存清单(ID, 根)[0].名).toBe("evil.jpg");
  });
  it("坏入站 id 不落盘", () => {
    expect(() => 暂存附件们("../x", [], 根)).toThrow();
    expect(读暂存清单("../x", 根)).toEqual([]);
  });
  it("清过期：confirmed / failed 满 1 天从「开始挂附件」算（入站先标 confirmed 再挂附件，不能一见就删；隔几天才挑客户的也不被清）", async () => {
    const 现在 = new Date(1_000_000_000_000);
    const ids = ["inbound00011", "inbound00012", "inbound00013", "inbound00014"];
    for (const id of ids) 暂存附件们(id, [{ 类: "文件", 名: "a.pdf", 字节: jpg }], 根);
    // 11 / 12：刚开始挂；13：挂开始满 1 天；14：收到 3 天但还没开始挂（没标记）
    await 挂附件们("fu1", [0], "inbound00011", 依赖(), 根, () => 现在.getTime() - 3600_000);
    await 挂附件们("fu1", [0], "inbound00012", 依赖(), 根, () => 现在.getTime() - 3600_000);
    await 挂附件们("fu1", [0], "inbound00013", 依赖(), 根, () => 现在.getTime() - 86_400_000);
    const 行: Record<string, { status: string; receivedAt: Date }> = {
      inbound00011: { status: "confirmed", receivedAt: new Date(现在.getTime() - 3 * 86_400_000) },
      inbound00012: { status: "failed", receivedAt: new Date(现在.getTime() - 3 * 86_400_000) },
      inbound00013: { status: "confirmed", receivedAt: new Date(现在.getTime() - 3 * 86_400_000) },
      inbound00014: { status: "confirmed", receivedAt: new Date(现在.getTime() - 3 * 86_400_000) },
    };
    expect(await 清过期暂存(async (id) => 行[id], 现在, 根)).toBe(1);
    expect(fs.readdirSync(根).sort()).toEqual(["inbound00011", "inbound00012", "inbound00014"]);
  });
  it("清过期：7 天（注入时钟）/ 已忽略 / 行没了清，没到期的留", async () => {
    for (const id of ["inbound00001", "inbound00002", "inbound00003", "inbound00004"]) 暂存附件们(id, [{ 类: "文件", 名: "a.pdf", 字节: jpg }], 根);
    const 现在 = new Date(1_000_000_000_000);
    const 行: Record<string, { status: string; receivedAt: Date } | null> = {
      inbound00001: { status: "draft", receivedAt: new Date(现在.getTime() - 暂存保留毫秒 + 1000) },
      inbound00002: { status: "draft", receivedAt: new Date(现在.getTime() - 暂存保留毫秒) },
      inbound00003: { status: "discarded", receivedAt: 现在 },
      inbound00004: null,
    };
    expect(await 清过期暂存(async (id) => 行[id], 现在, 根)).toBe(3);
    expect(fs.readdirSync(根)).toEqual(["inbound00001"]);
    清暂存("inbound00001", 根);
    expect(fs.readdirSync(根)).toEqual([]);
  });
});

describe("挂到跟进", () => {
  it("选中的暂存文件已不在 / 清单没了：记进 没存「文件已经不在了」，不静默滤掉", async () => {
    暂存附件们(ID, [{ 类: "图片", 名: "a.jpg", 字节: jpg }, { 类: "文件", 名: "b.pdf", 字节: jpg }], 根);
    fs.rmSync(path.join(根, ID, "1"));
    const r = await 挂附件们("fu1", [0, 1, 7], ID, 依赖(), 根);
    expect(r.存了.map((x) => x.序号)).toEqual([0]);
    expect(r.没存.map((x) => [x.序号, x.原因])).toEqual([[1, "文件已经不在了"], [7, "文件已经不在了"]]);
  });

  it("图片按图片收；html / 假扩展名图片 / 视频 / 文件按下载文件（聊天记录类型），都不放宽", async () => {
    expect(定类型("a.jpg", jpg)).toEqual({ mime: "image/jpeg", tag: null });
    expect(定类型("a.jpg", new Uint8Array([60, 104]))).toEqual({ mime: "application/octet-stream", tag: "聊天记录" });
    expect(定类型("a.html", jpg).mime).toBe("application/octet-stream");
    expect(定类型("a.svg", jpg).mime).toBe("application/octet-stream");
    暂存附件们(ID, [{ 类: "图片", 名: "a.jpg", 字节: jpg }, { 类: "视频", 名: "v.mp4", 字节: jpg }, { 类: "文件", 名: "x.html", 字节: jpg }], 根);
    const d = 依赖();
    const r = await 挂附件们("fu1", [0, 1, 2], ID, d, 根);
    expect(r.存了.length).toBe(3);
    expect(d.存过.map((x) => x.mime)).toEqual(["image/jpeg", "application/octet-stream", "application/octet-stream"]);
    expect(d.存过.map((x) => x.tag)).toEqual([null, "聊天记录", "聊天记录"]);
  });
  it("单个失败跳过、写明原因，别的照存", async () => {
    暂存附件们(ID, [{ 类: "图片", 名: "a.jpg", 字节: jpg }, { 类: "文件", 名: "b.pdf", 字节: jpg }, { 类: "文件", 名: "c.pdf", 字节: jpg }], 根);
    let n = 0;
    const d = 依赖({ 存: async () => { if (++n === 2) throw new Error("盘满"); return { id: `a${n}` }; } });
    const r = await 挂附件们("fu1", [0, 1, 2], ID, d, 根);
    expect(r.存了.map((x) => x.序号)).toEqual([0, 2]);
    expect(r.没存).toEqual([{ 序号: 1, 名: "b.pdf", 原因: "存盘失败" }]);
  });
  it("超大小 / 超条数 / 文件已丢 跳过", async () => {
    暂存附件们(ID, [{ 类: "文件", 名: "big.pdf", 字节: new Uint8Array(20 * 1024 * 1024 + 1) }, { 类: "文件", 名: "ok.pdf", 字节: jpg }], 根);
    const r = await 挂附件们("fu1", [0, 1], ID, 依赖({ 已有: async () => 100 }), 根);
    expect(r.存了).toEqual([]);
    expect(r.没存.map((x) => x.名)).toEqual(["big.pdf", "ok.pdf"]);
    expect(r.没存[0].原因).toContain("超了");
    fs.rmSync(path.join(根, ID, "1"));
    const r2 = await 挂附件们("fu1", [1], ID, 依赖(), 根);
    expect(r2.没存[0].原因).toBe("文件已经不在了");
  });
  it("没权限：全部没存（清单外序号也记同一原因），不动文件", async () => {
    暂存附件们(ID, [{ 类: "图片", 名: "a.jpg", 字节: jpg }], 根);
    const d = 依赖({ 认权: async () => "你没有权限" });
    const r = await 挂附件们("fu1", [0, 99], ID, d, 根);
    expect(r.存了).toEqual([]);
    expect(r.没存).toEqual([{ 序号: 0, 名: "a.jpg", 原因: "你没有权限" }, { 序号: 99, 名: "", 原因: "你没有权限" }]);
    expect(d.存过).toEqual([]);
  });
});
