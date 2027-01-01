/**
 * T-1575：渠道页逐个项目判「能不能看金额」，每判一次扫全员、每位成员再查两次开关、每次读一回授权文件，8 万多个项目占住整台服务几十秒。
 * 钉两件事：同一段同步代码里不管判多少次只看一次盘（下一拍照旧现看）；单人判断不扫全员，结果和名单那份逐人一样。
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import { 能力, 注入开关读取 } from "@/lib/capability";
import { 接上能力授权, 清能力授权缓存 } from "@/lib/capability-license";
import { 可标已开票的人, 是可标已开票的人, 开票列表财务 } from "@/lib/project-core/finance-board/people";
import type { 组织 } from "@/lib/project-core/org-core";

const 还原: (() => void)[] = [];
afterEach(() => {
  while (还原.length) 还原.pop()!();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  清能力授权缓存();
});

const [写死甲, 写死乙] = [...开票列表财务];
const 人 = (职位: string | null, 角色们: string[]) => ({ 职位, deptId: null, 角色们 });
const 造组织 = (指定?: string[], 可标: string[] = []) =>
  ({
    成员: new Map([
      [写死甲, 人(null, ["sales"])], [写死乙, 人(null, [])],
      ["财", 人("财务主管", ["sales"])], ["转走的财", 人("销售", ["sales"])], ["销", 人(null, ["sales"])],
    ]),
    部门: new Map(), 指定人: 指定 ? { 财务: new Set(指定) } : {}, 可标已开票: new Set(可标),
  }) as unknown as 组织;

async function 起(开: boolean) {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.stubEnv("ENT_LICENSE_PATH", "/没有这个文件/授权.json");
  还原.push(注入开关读取(() => 开));
  还原.push(await 接上能力授权());
}

describe("判很多次只看一次盘", () => {
  it("同一段同步代码判 1000 次 = 看 1 次；下一拍再判又现看一次", async () => {
    await 起(true);
    await null;
    const 看盘 = vi.spyOn(fs, "statSync");
    for (let i = 0; i < 1000; i++) 能力("project");
    expect(看盘).toHaveBeenCalledTimes(1);
    await null;
    能力("project");
    expect(看盘).toHaveBeenCalledTimes(2);
  });
});

describe("单人判断和名单一样，且不扫全员", () => {
  const 场面: [string, boolean, 组织][] = [
    ["板块开、没设过名单", true, 造组织()],
    ["板块开、设过名单", true, 造组织(["财", "转走的财", 写死甲, "不在职的"])],
    ["板块开、名单设成空", true, 造组织([])],
    ["板块关、按旧设置", false, 造组织(["财"], ["销", "不在职的"])],
  ];
  it.each(场面)("%s", async (_名, 开, org) => {
    await 起(开);
    const 名单 = 可标已开票的人(org);
    for (const id of [...org.成员.keys(), "不在职的", "没这个人"]) expect(是可标已开票的人(org, id), id).toBe(名单.includes(id));
    const 扫 = vi.spyOn(org.成员, "keys");
    是可标已开票的人(org, "销");
    expect(扫).not.toHaveBeenCalled();
  });
  it("没有组织 = 不是", () => expect(是可标已开票的人(null, "财")).toBe(false));
});
