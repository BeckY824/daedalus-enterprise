/**
 * 列表默认显示列（1214A）：按人算（我的列表默认列）和写入口（设列表默认列）。全部替身，不连库、不碰真实今天。
 * 红绿点：没设 = 空且不读组织 / 字段权限；各角色挑各自那套；字段权限「看不到」的列不出现；只读管理员 / 非系统管理员写不进；不认识的列整份拒；写了留痕。
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const 存: { 值: unknown } = { 值: null };
const 读组织 = vi.fn<() => Promise<unknown>>();
const 字段权限of = vi.fn<(id: string) => Promise<(名: string) => string>>();
const setSetting = vi.fn(async (_k: string, v: unknown) => { 存.值 = v; });
const recordAudit = vi.fn(async (_x: unknown) => {});
const 能改 = vi.fn<(...a: unknown[]) => boolean>();
const 权限组织 = vi.fn(async () => ({}));

vi.mock("@/lib/settings", () => ({ getSetting: async () => 存.值, setSetting: (k: string, v: unknown) => setSetting(k, v) }));
vi.mock("@/lib/enterprise/org", () => ({ 读组织: () => 读组织(), 权限组织: () => 权限组织() }));
vi.mock("@/lib/enterprise/field-perm", () => ({ 字段权限of: (id: string) => 字段权限of(id) }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "me", role: "ADMIN" }) }));
vi.mock("@/lib/audit", () => ({ recordAudit: (x: unknown) => recordAudit(x) }));
vi.mock("@/lib/enterprise/permissions", () => ({ 能改后台设置: (...a: unknown[]) => 能改(...a) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/not-there", () => ({ 不在了: (e: unknown) => ({ ok: false as const, error: String(e) }) }));

const 组织 = (角色们: string[]) => ({ 成员: new Map([["u1", { 角色们 }]]) });
const 全能改 = (_名: string) => "改";

beforeEach(() => { 存.值 = null; vi.clearAllMocks(); 字段权限of.mockResolvedValue(全能改); 能改.mockReturnValue(true); });

describe("我的列表默认列", () => {
  it("没设 = {}，不读组织、不查字段权限", async () => {
    const { 我的列表默认列 } = await import("@/lib/enterprise/list-cols");
    expect(await 我的列表默认列("u1")).toEqual({});
    expect(读组织).not.toHaveBeenCalled();
    expect(字段权限of).not.toHaveBeenCalled();
  });
  it("销售、渠道运营、销售管理各取各的，没设角色的取全员，页键对应 DataList 的页", async () => {
    存.值 = { customers: { all: ["customerNo"], sales: ["phone"], channel_ops: ["level"] }, leads: { all: ["node"] }, pool: { sales: ["属性"] } };
    const { 我的列表默认列 } = await import("@/lib/enterprise/list-cols");
    读组织.mockResolvedValue(组织(["sales"]));
    expect(await 我的列表默认列("u1")).toEqual({ customers: ["phone"], "ent-leads-v2": ["node"], pool: ["属性"] });
    读组织.mockResolvedValue(组织(["channel_ops"]));
    expect(await 我的列表默认列("u1")).toEqual({ customers: ["level"], "ent-leads-v2": ["node"] });
    读组织.mockResolvedValue(组织(["sales_mgr"]));
    expect(await 我的列表默认列("u1")).toEqual({ customers: ["customerNo"], "ent-leads-v2": ["node"] });
    读组织.mockResolvedValue(组织([]));
    expect(await 我的列表默认列("u1")).toEqual({ customers: ["customerNo"], "ent-leads-v2": ["node"] });
  });
  it("项目列表：有市场身份的人看的项目页（ent-projects-market）和普通项目页拿同一套", async () => {
    存.值 = { projects: { channel_ops: ["node", "amount"] } };
    const { 我的列表默认列 } = await import("@/lib/enterprise/list-cols");
    读组织.mockResolvedValue(组织(["channel_ops"]));
    expect(await 我的列表默认列("u1")).toEqual({ "ent-projects": ["node", "amount"], "ent-projects-market": ["node", "amount"] });
  });
  it("字段权限里「看不到」的列不出现（电话），「只能看」的照常；剩 0 列 = 当没设", async () => {
    存.值 = { customers: { all: ["phone", "customerNo", "custStatus"] }, pool: { all: ["电话"] } };
    读组织.mockResolvedValue(组织(["sales"]));
    字段权限of.mockResolvedValue((名: string) => (名 === "电话" ? "藏" : 名 === "跟进状态" ? "看" : "改"));
    const { 我的列表默认列 } = await import("@/lib/enterprise/list-cols");
    expect(await 我的列表默认列("u1")).toEqual({ customers: ["customerNo", "custStatus"] });
  });
});

describe("设列表默认列（写入口）", () => {
  it("系统管理员写得进：存整份、留痕一条", async () => {
    const { 设列表默认列 } = await import("@/app/(app)/settings/list-cols-actions");
    expect(await 设列表默认列({ customers: { sales: ["phone", "customerNo"] } })).toEqual({ ok: true });
    expect(setSetting).toHaveBeenCalledWith("enterprise.list_default_cols", { customers: { sales: ["customerNo", "phone"] } });
    expect(recordAudit).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(recordAudit.mock.calls[0])).toContain("客户·销售成员");
  });
  it("只读管理员 / 别的角色（能改后台设置 = 否）一律拒，什么都不写", async () => {
    能改.mockReturnValue(false);
    const { 设列表默认列 } = await import("@/app/(app)/settings/list-cols-actions");
    expect(await 设列表默认列({ customers: { all: ["phone"] } })).toMatchObject({ ok: false });
    expect(setSetting).not.toHaveBeenCalled();
    expect(recordAudit).not.toHaveBeenCalled();
  });
  it("不认识的列表 / 角色 / 列名整份拒，不留痕", async () => {
    const { 设列表默认列 } = await import("@/app/(app)/settings/list-cols-actions");
    for (const 坏 of [{ customers: { all: ["不存在"] } }, { nope: { all: ["x"] } }, { customers: { 老板: ["phone"] } }, "x"]) {
      expect(await 设列表默认列(坏)).toMatchObject({ ok: false });
    }
    expect(setSetting).not.toHaveBeenCalled();
    expect(recordAudit).not.toHaveBeenCalled();
  });
  it("没改动不写不留痕；清掉一套（空清单）写进去并留痕", async () => {
    存.值 = { customers: { all: ["phone"] } };
    const { 设列表默认列 } = await import("@/app/(app)/settings/list-cols-actions");
    expect(await 设列表默认列({ customers: { all: ["phone"] } })).toEqual({ ok: true });
    expect(setSetting).not.toHaveBeenCalled();
    expect(await 设列表默认列({ customers: { all: [] } })).toEqual({ ok: true });
    expect(setSetting).toHaveBeenCalledWith("enterprise.list_default_cols", {});
    expect(JSON.stringify(recordAudit.mock.calls[0])).toContain("清掉");
  });
});
