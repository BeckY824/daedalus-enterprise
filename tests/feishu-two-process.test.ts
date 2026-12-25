/**
 * 飞书不重复写：真的两个 node 进程、同一份库（T-0440 收尾）。父进程建数据并指挥，两个子进程（feishu-two-process-child.ts）各自走挑客户写入 / 直写。
 * 8 景（同时点、慢写同时放 / 先放一 / 先放二、第一次收尾坏、直写慢同时放 / 先放一、直写收尾坏）每景 K_N 轮（默认 5），每轮最终必须恰好 1 条、已写入；直写收尾坏还要行上有客户、有 1 条留痕。
 * 钟只在子进程里拨 Date.now（不等真实时间）。
 */
import { it, expect, vi } from "vitest";
import net from "node:net"; import readline from "node:readline"; import { spawn } from "node:child_process";
import { defaultClient as db } from "@/lib/prisma"; import { resetDb } from "./reset"; import { setSetting } from "@/lib/settings";
it("两个进程同一份库", async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1"); await resetDb();
  const 我 = (await db.user.create({ data: { email: "me", name: "测试销售", title: "销售", role: "SALES", password: "x", feishuOpenId: "ou_me" } })).id;
  await db.entMember.create({ data: { userId: 我, bizRole: "sales" } }); await setSetting("enterprise.rule.org_scope", true);
  type 端 = { s: net.Socket; pid: number }; const 端们: Record<string, 端> = {}; const 等们 = new Map<string, (v: unknown) => void>(); const 早 = new Map<string, unknown>();
  const 等 = (k: string) => new Promise<unknown>((r) => { if (早.has(k)) { r(早.get(k)); 早.delete(k); } else 等们.set(k, r); });
  const 到 = (k: string, v: unknown) => { const f = 等们.get(k); if (f) { 等们.delete(k); f(v); } else 早.set(k, v); };
  const srv = net.createServer((s) => readline.createInterface({ input: s }).on("line", (l) => { const m = JSON.parse(l); if (m.谁) { 端们[m.谁] = { s, pid: m.pid }; 到("连" + m.谁, 1); } else if (m.到门) 到("门" + m.到门, 1); else 到("完" + m.完, m.r); }));
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r())); const port = (srv.address() as net.AddressInfo).port;
  const 子错: string[] = [];
  const 子们 = ["A", "B"].map((n) => spawn("node_modules/.bin/vitest", ["run", "--config", "tests/feishu-two-process-child.config.ts"], { env: { ...process.env, K_PORT: String(port), K_NAME: n, VITEST: "", VITEST_WORKER_ID: "", VITEST_POOL_ID: "" }, stdio: ["ignore", "pipe", "pipe"] }));
  子们.forEach((c, i) => { let t = ""; c.stdout.on("data", (d) => (t += d)); c.stderr.on("data", (d) => (t += d)); c.on("exit", (x) => { if (x) 子错.push(`子进程${i}退出码${x}：${t.slice(-600)}`); }); });
  await Promise.all([等("连A"), 等("连B")]);
  const 发 = (n: string, o: object) => 端们[n].s.write(JSON.stringify(o) + "\n"); let 号 = 0;
  const 结: Record<string, Record<string, number>> = {}; const 坏例: unknown[] = [];
  const 轮 = Number(process.env.K_N ?? 5);
  for (const 景 of ["同时点", "慢写_同时放", "慢写_先放一", "慢写_先放二", "慢写_一收尾坏", "直写慢_同时放", "直写慢_先放一", "直写_收尾坏"]) for (let i = 0; i < 轮; i++) {
    const 标 = `${景}${i}`; const 客 = (await db.customer.create({ data: { contacts: { create: { name: "王经理", isPrimary: true } }, name: `${标}星河公司`, phone: "", salesOwnerId: 我 } })).id; const 项 = (await db.project.create({ data: { name: 标, customerId: 客, ownerId: 我, creatorId: 我 } })).id;
    const 文 = `${标}星河公司 客户问了报价和交期`; const 卡 = { id: "c1", kind: "add_followup", customerId: 客, customerName: "x", type: "WECHAT", title: "", content: 文, occurredAt: "", reason: "r" };
    const 直 = 景.startsWith("直写");
    const 行 = (await db.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: 标, senderExternalId: "ou_me", rawContent: 直 ? JSON.stringify({ event: { message: { message_id: "om" + 标, message_type: "text", content: JSON.stringify({ text: 文 }) } } }) : "{}", status: 直 ? "pending" : "draft", draftJson: 直 ? null : JSON.stringify({ 文, 卡, 候选: [客], 原因: "x", 成员id: 我 }) } })).id;
    const 基 = { 我, 行, 客, 项, 卡 }; const a = ++号; let rs: unknown[];
    if (景 === "同时点") { const b = ++号; const p = [等("完" + a), 等("完" + b)]; 发("A", { ...基, 号: a }); 发("B", { ...基, 号: b }); rs = await Promise.all(p); }
    else if (景 === "直写_收尾坏") { const p = 等("完" + a); 发("A", { ...基, 号: a, 直: true, 坏: true }); rs = [await p]; const x = await db.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行 } }); rs.push({ 行客户: !!x.customerId, 编号: !!x.followUpId, 留痕: await db.auditLog.count({ where: { action: "ai_apply", detail: { contains: x.followUpId ?? "无" } } }) }); const q = `行客户${!!x.customerId} 留痕${(rs[1] as { 留痕: number }).留痕}`; (结["直写_收尾坏·明细"] ??= {})[q] = (结["直写_收尾坏·明细"][q] ?? 0) + 1; }
    else {
      const 完a = 等("完" + a), 门a = 等("门" + a); 发("A", { ...基, 号: a, 卡门: true, 直, 坏: 景 === "慢写_一收尾坏" }); await 门a;
      const 放 = ++号; const p放 = 等("完" + 放); 发("B", { ...基, 号: 放, 偏: 180_000 }); await p放;
      const b = ++号; const 完b = 等("完" + b), 门b = 等("门" + b); 发("B", { ...基, 号: b, 偏: 180_000, 卡门: true }); const 占到 = await Promise.race([门b.then(() => true), 完b.then(() => false)]);
      if (景.endsWith("先放二") && 占到) { 发("B", { 令: "开门" }); await 完b; 发("A", { 令: "开门" }); await 完a; }
      else if (景.endsWith("同时放")) { 发("A", { 令: "开门" }); if (占到) 发("B", { 令: "开门" }); }
      else { 发("A", { 令: "开门" }); await 完a; if (占到) 发("B", { 令: "开门" }); }
      rs = [占到, await 完a, 占到 ? await 完b.catch(() => 0) : 0];
    }
    const 刚 = await db.followUp.count({ where: { customerId: 客 } }); const 态 = (await db.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行 } }));
    const z1 = ++号; let pz = 等("完" + z1); 发("B", { ...基, 号: z1, 偏: 400_000 }); await pz; const z2 = ++号; pz = 等("完" + z2); 发("A", { ...基, 号: z2, 偏: 400_000 }); const 末 = await pz;
    const 终 = await db.followUp.count({ where: { customerId: 客 } }); const 尾 = await db.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 行 } });
    const k = `当场${刚}条/${态.status}→再点后${终}条/${尾.status}`; (结[景] ??= {})[k] = (结[景][k] ?? 0) + 1; if (终 !== 1 || i === 0) 坏例.push({ 标, rs, 末 });
  }
  expect(new Set([process.pid, 端们.A.pid, 端们.B.pid]).size, "三个不同的进程").toBe(3);
  for (const n of ["A", "B"]) 发(n, { 令: "完" }); await Promise.all(子们.map((c) => new Promise((r) => (c.exitCode !== null ? r(0) : c.on("exit", r))))); srv.close();
  expect(子错, "子进程没出错").toEqual([]);
  for (const [景, o] of Object.entries(结)) for (const k of Object.keys(o)) expect.soft(k, 景).toMatch(景 === "直写_收尾坏·明细" ? /行客户true 留痕1/ : /→再点后1条\/confirmed$/);
}, 600_000);
