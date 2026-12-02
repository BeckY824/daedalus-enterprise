/**
 * 默认为空且没人加过项的字典类（只有 channelStrategy）：每次读都「建默认」那一支，12-02 前每次都 upsert 一次
 * entDict.defaultAdded.<类> 的 Setting（updatedAt 被顶掉，设置缓存跟着失效）。值没变就不写。
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 企业字典 } from "@/lib/enterprise/dict";

const key = "entDict.defaultAdded.channelStrategy";

beforeEach(async () => {
  await resetDb();
  vi.stubEnv("CRM_ENTERPRISE", "1");
});

describe("默认为空的字典类重复读不重复写 Setting", () => {
  it("第二次读：记号行的 updatedAt 不动", async () => {
    expect(await 企业字典("channelStrategy")).toEqual([]);
    const 第一次 = await prisma.setting.findUnique({ where: { key } });
    expect(第一次).not.toBeNull();
    await new Promise((r) => setTimeout(r, 20));
    expect(await 企业字典("channelStrategy")).toEqual([]);
    const 第二次 = await prisma.setting.findUnique({ where: { key } });
    expect(第二次!.updatedAt.getTime()).toBe(第一次!.updatedAt.getTime());
  });

  it("管理员加过项之后照常读到、记号不变", async () => {
    await 企业字典("channelStrategy");
    await prisma.entDictItem.create({ data: { kind: "channelStrategy", name: "投流", active: true, sort: 0 } });
    const r = await 企业字典("channelStrategy");
    expect(r.map((x) => x.name)).toEqual(["投流"]);
  });
});
