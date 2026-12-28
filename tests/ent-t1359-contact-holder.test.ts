/**
 * T-1359 联系人负责人：共享给谁（没结束项目的负责人、已进组组员）就显示谁；没共享显示客户负责人；公海写「暂无」。现算，撤了马上变
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 联系人负责人, 公海无负责人话 } from "@/lib/enterprise/contact-holder";

// 固定时钟（某个周三北京 10:00；只假 Date，定时器照走）
vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(1_949_767_200_000);

let 主 = "", 甲 = "", 乙 = "", 客 = "";
const 人 = async (名: string, active = true) => (await raw.user.create({ data: { name: 名, email: `${名}@t.local`, password: "x", active } })).id;
const 项目 = (ownerId: string, 更多: object = {}) => raw.project.create({ data: { customerId: 客, ownerId, creatorId: ownerId, name: "项目", node: "初步接洽", ...更多 } });

beforeEach(async () => {
  await resetDb();
  主 = await 人("负责人");
  甲 = await 人("组员甲");
  乙 = await 人("组员乙");
  客 = (await raw.customer.create({ data: { name: "测试客户", phone: "13900001301", salesOwnerId: 主 } })).id;
});

describe("联系人负责人", () => {
  it("没共享 = 客户负责人；自己名下的项目不算共享", async () => {
    await 项目(主);
    expect(await 联系人负责人(客)).toBe("负责人");
  });

  it("共享给几位都列；撤销、换人马上跟着变", async () => {
    const p = await 项目(甲);
    const m = await raw.projectMember.create({ data: { projectId: p.id, userId: 乙, inviteStatus: "JOINED" } });
    expect(await 联系人负责人(客)).toBe("组员甲、组员乙");
    await raw.projectMember.delete({ where: { id: m.id } });
    expect(await 联系人负责人(客)).toBe("组员甲");
    await raw.project.update({ where: { id: p.id }, data: { ownerId: 主 } });
    expect(await 联系人负责人(客)).toBe("负责人");
    await raw.customer.update({ where: { id: 客 }, data: { salesOwnerId: 甲 } });
    expect(await 联系人负责人(客)).toBe("负责人"); // 原负责人的项目这时算共享
  });

  it("没进组的、停用的、结束 / 公海 / 删掉的项目不算", async () => {
    const p = await 项目(主);
    await raw.projectMember.create({ data: { projectId: p.id, userId: 甲, inviteStatus: "INVITED" } });
    await 项目(甲, { result: "丢单" });
    await 项目(甲, { pooledAt: new Date() });
    await 项目(甲, { deletedAt: new Date() });
    await 项目(await 人("停用的", false));
    expect(await 联系人负责人(客)).toBe("负责人");
  });

  it("负责人停用：没人共享写明已停用；共享给别人写共享的人", async () => {
    await raw.user.update({ where: { id: 主 }, data: { active: false } });
    expect(await 联系人负责人(客)).toBe("负责人（已停用）");
    await 项目(甲);
    expect(await 联系人负责人(客)).toBe("组员甲");
  });

  it("客户在公海", async () => {
    await 项目(甲);
    await raw.customerPool.create({ data: { customerId: 客, reason: "测试" } });
    expect(await 联系人负责人(客)).toBe(公海无负责人话);
  });
});
