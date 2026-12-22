/**
 * 附件占比（lib/enterprise/attach-usage.ts，二阶段 5.2）：开关显式 true 才开；只有系统管理员能看；
 * 按部门 / 人 / 文件类型汇总体积和件数；只读。测试数据全是编的
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 注入授权读取 } from "@/lib/capability";
import { 能看附件占比, 附件占比键, 读附件占比, 汇总附件占比, 文件类型of, 附件占比没开, 只有系统管理员能看附件占比, 无部门名, 未知人名 } from "@/lib/enterprise/attach-usage";

let 还原: (() => void) | null = null;
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  还原 = 注入授权读取(() => ({ 状态: "缺失", 原因: "无" }));
});
afterEach(async () => {
  还原?.();
  await raw.setting.deleteMany({ where: { key: { startsWith: "enterprise.cap." } } });
  清能力缓存();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe("纯汇总", () => {
  it("文件类型按 mime 归类", () => {
    expect(文件类型of("image/jpeg")).toBe("图片");
    expect(文件类型of("audio/mpeg")).toBe("音频");
    expect(文件类型of("video/mp4")).toBe("视频");
    expect(文件类型of("application/pdf")).toBe("PDF");
    expect(文件类型of("application/vnd.openxmlformats-officedocument.wordprocessingml.document")).toBe("文档");
    expect(文件类型of("application/zip")).toBe("其他");
  });
  it("按部门 / 人 / 类型汇总，体积大的在前；没部门、没上传人单列", () => {
    const r = 汇总附件占比(
      [
        { userId: "a", mime: "image/png", 件数: 2, 字节: 300 },
        { userId: "a", mime: "application/pdf", 件数: 1, 字节: 100 },
        { userId: "b", mime: "image/png", 件数: 1, 字节: 50 },
        { userId: null, mime: "audio/mpeg", 件数: 1, 字节: 10 },
      ],
      new Map([["a", "甲"], ["b", "乙"]]),
      new Map([["a", "销售一部"]]),
    );
    expect(r.总件数).toBe(5);
    expect(r.总字节).toBe(460);
    expect(r.按部门.map((x) => [x.名, x.件数, x.字节])).toEqual([["销售一部", 3, 400], [无部门名, 2, 60]]);
    expect(r.按人.map((x) => [x.名, x.字节])).toEqual([["甲", 400], ["乙", 50], [未知人名, 10]]);
    expect(r.按类型.map((x) => [x.名, x.字节])).toEqual([["图片", 350], ["PDF", 100], ["音频", 10]]);
  });
});

describe("门", () => {
  async function 造() {
    const 老板 = await raw.user.create({ data: { email: "boss", name: "老板", title: "", role: "ADMIN", password: "x" } });
    const 乙 = await raw.user.create({ data: { email: "yi", name: "乙", title: "", role: "SALES", password: "x" } });
    await raw.entMember.createMany({ data: [{ userId: 老板.id, bizRole: "director" }, { userId: 乙.id, bizRole: "sales" }] });
    await raw.attachment.create({ data: { name: "a.jpg", mime: "image/jpeg", size: 1000, sha256: "x1", userId: 乙.id } });
    await raw.attachment.create({ data: { name: "b.pdf", mime: "application/pdf", size: 500, sha256: "x2", userId: 乙.id } });
    return { 老板: { id: 老板.id, role: "ADMIN" }, 乙: { id: 乙.id, role: "SALES" } };
  }
  it("开关没设 = 关：系统管理员也读不到", async () => {
    const { 老板 } = await 造();
    expect(await 读附件占比(prisma, 老板)).toEqual({ ok: false, error: 附件占比没开 });
  });
  it("开关开着：非系统管理员拒，系统管理员读到汇总；读完库里附件不变", async () => {
    const { 老板, 乙 } = await 造();
    await 写能力开关("attach-usage", true);
    expect(await 读附件占比(prisma, 乙)).toEqual({ ok: false, error: 只有系统管理员能看附件占比 });
    const r = await 读附件占比(prisma, 老板);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.数据.总件数).toBe(2);
      expect(r.数据.总字节).toBe(1500);
      expect(r.数据.按人[0]).toMatchObject({ 名: "乙", 件数: 2, 字节: 1500 });
    }
    expect(await raw.attachment.count()).toBe(2);
  });
  it("不是企业版：不给", async () => {
    const { 老板 } = await 造();
    await 写能力开关("attach-usage", true);
    vi.stubEnv("CRM_ENTERPRISE", "0");
    expect((await 读附件占比(prisma, 老板)).ok).toBe(false);
  });
});

describe("开关与入口", () => {
  async function 老板() {
    const u = await raw.user.create({ data: { email: "boss2", name: "老板", title: "", role: "ADMIN", password: "x" } });
    await raw.entMember.create({ data: { userId: u.id, bizRole: "director" } });
    return { id: u.id, role: "ADMIN" };
  }
  it("键登记在能力表里、也在现状放行里（T-0810：不登记的话普通授权签不进；不放行的话现状模式打不开）", async () => {
    const { 能力表, 现状放行新增 } = await import("@/lib/capability-data");
    expect(Object.values(能力表) as string[]).toContain(附件占比键);
    expect(现状放行新增 as readonly string[]).toContain(附件占比键);
  });
  it("现状模式（无授权文件）下开关写 true 能开", async () => {
    const me = await 老板();
    await 写能力开关(附件占比键, true);
    expect(await 能看附件占比(me)).toBe(true);
    expect((await 读附件占比(prisma, me)).ok).toBe(true);
  });
  it("写 false / 没设都关", async () => {
    const me = await 老板();
    expect(await 能看附件占比(me)).toBe(false);
    await 写能力开关(附件占比键, false);
    expect(await 能看附件占比(me)).toBe(false);
  });
  it("非系统管理员入口条件为 false", async () => {
    const 乙 = await raw.user.create({ data: { email: "yi2", name: "乙", title: "", role: "SALES", password: "x" } });
    await raw.entMember.create({ data: { userId: 乙.id, bizRole: "sales" } });
    await 写能力开关(附件占比键, true);
    expect(await 能看附件占比({ id: 乙.id, role: "SALES" })).toBe(false);
  });
  it("单组体积超 2^31 不报错、按真值汇总", async () => {
    const me = await 老板();
    await 写能力开关(附件占比键, true);
    await raw.attachment.createMany({ data: [
      { name: "a.mp4", mime: "video/mp4", size: 2_000_000_000, sha256: "b1", userId: me.id },
      { name: "b.mp4", mime: "video/mp4", size: 2_000_000_000, sha256: "b2", userId: me.id },
    ] });
    const r = await 读附件占比(prisma, me);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.数据.总字节).toBe(4_000_000_000);
      expect(r.数据.按类型[0]).toMatchObject({ 名: "视频", 件数: 2, 字节: 4_000_000_000 });
    }
  });
});
