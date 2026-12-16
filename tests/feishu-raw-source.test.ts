/** 261-4：判有效的聊天原文先取入站行里的原文，取不到再读附件；删附件 / 没挂上 / 自传同名文件都不影响；空文件与读盘失败分开 */
import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 读沟通附件们 } from "@/lib/enterprise/tri-state-db";
import { 无效沟通原因of } from "@/lib/enterprise/tri-state-quota";

afterAll(() => prisma.$disconnect());
const 长原文 = "客户：想要三台设备，预算十万以内\n我：好的，我下周三带方案过来";
const 纪要长 = "谈了什么：客户问候，销售回应并确认有什么可以帮忙。\n下一步：等客户说明需求。";
const 词 = [] as never;
let uid = "";

async function 造跟进(入站文: string | null) {
  const c = await prisma.customer.create({ data: { name: "QA-客户", phone: "", salesOwnerId: uid } });
  const f = await prisma.followUp.create({ data: { customerId: c.id, ownerId: uid, type: "OTHER", title: "微信", content: 纪要长 } });
  if (入站文 !== null) await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `rw-${Math.random()}`, senderExternalId: "ou_me", rawContent: "{}", status: "confirmed", followUpId: f.id, customerId: c.id, draftJson: JSON.stringify({ 文: 入站文, 总结: "总结文" }) } });
  return f.id;
}
const 挂 = (followUpId: string, name: string, tag: string | null = "聊天记录") => prisma.attachment.create({ data: { followUpId, name, mime: "application/octet-stream", size: 1, sha256: "x", tag } });
const 判 = async (id: string, 读: (a: string) => Promise<Uint8Array | null> = async () => null) => 无效沟通原因of(纪要长, { 附件: (await 读沟通附件们([id], 词, prisma, 读)).get(id) });

beforeEach(async () => {
  await resetDb();
  uid = (await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x" } })).id;
});

describe("判有效的原文来源", () => {
  it("271-1 老记录（入站行有短「文」、没有「总结」）不重判：不读入站原文，没附件就按正文算有效", async () => {
    const c = await prisma.customer.create({ data: { name: "QA-客户", phone: "", salesOwnerId: uid } });
    const f = await prisma.followUp.create({ data: { customerId: c.id, ownerId: uid, type: "OTHER", title: "微信", content: 纪要长 } });
    await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: "old-1", senderExternalId: "ou_me", rawContent: "{}", status: "confirmed", followUpId: f.id, customerId: c.id, draftJson: JSON.stringify({ 文: "客户：在吗" }) } });
    expect(await 判(f.id)).toBeNull();
  });
  it("「在吗」+ 长纪要：没挂附件 / 删了附件重算，都仍不算有效", async () => {
    const id = await 造跟进("客户：在吗");
    expect(await 判(id)).not.toBeNull();
    const a = await 挂(id, "聊天原文.txt");
    expect(await 判(id, async () => Buffer.from("客户：在吗"))).not.toBeNull();
    await prisma.attachment.delete({ where: { id: a.id } });
    expect(await 判(id)).not.toBeNull();
  });
  it("员工自传同名长文件不能把无效变有效", async () => {
    const id = await 造跟进("客户：在吗");
    await 挂(id, "聊天原文.txt", null);
    expect(await 判(id, async () => Buffer.from(长原文))).not.toBeNull();
  });
  it("只有「在吗」的压缩包（挂着聊天记录 txt）不算有效；原文长的算有效、删附件后仍有效", async () => {
    const 短 = await 造跟进("客户：在吗");
    await 挂(短, "聊天记录.txt");
    expect(await 判(短)).not.toBeNull();
    const 长 = await 造跟进(长原文);
    expect(await 判(长)).toBeNull();
  });
  it("没有入站行：读附件；空文件 = 没内容不算有效，读盘失败 = 读不到按算有效", async () => {
    const 空 = await 造跟进(null);
    await 挂(空, "聊天原文.txt");
    expect(await 判(空, async () => new Uint8Array())).not.toBeNull();
    expect(await 判(空, async () => null)).toBeNull();
    expect(await 判(空, async () => Buffer.from(长原文))).toBeNull();
  });
  it("批量：一次取齐多条", async () => {
    const a = await 造跟进("客户：在吗");
    const b = await 造跟进(长原文);
    const m = await 读沟通附件们([a, b], 词);
    expect(m.get(a)?.原文).toBe("客户：在吗");
    expect(m.get(b)?.原文).toBe(长原文);
  });
});
