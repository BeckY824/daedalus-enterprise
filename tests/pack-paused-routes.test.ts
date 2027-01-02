/** 停付费以后包接口回停用原话、库不变；续费后照常（T-1906）。数据编造。 */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
vi.hoisted(() => { process.env.CRM_ENTERPRISE = "1"; });
const 我 = vi.hoisted(() => ({ id: "u-t1906", name: "编的", role: "ADMIN" }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => 我 }));
vi.mock("@/lib/biz-core/view-as", async (原) => ({ ...(await 原<object>()), 视图拒绝响应: async () => null }));
vi.mock("@/lib/enterprise/recording/rec-db", async (原) => ({ ...(await 原<object>()), 录音点评开着: async () => true }));
// 财务附件的查看权照放行，这里只看停没停
vi.mock("@/packs/attachment-steps", async (原) => {
  const m = await 原<typeof import("@/packs/attachment-steps")>();
  return { ...m, 附件口: { ...m.附件口, 认凭证挂件: async () => ({ 叫法: "编的回款" }) } };
});
import { defaultClient as db } from "@/lib/prisma";
import { 停用话 } from "@/lib/packs-off";
import { resetDb } from "./reset";

const 停 = (v: string) => void (process.env.CRM_PACKS_PAUSED = v);
const 求 = (查 = "", method = "POST") => new Request(`http://x.test/api?${查}`, { method, ...(method === "GET" ? {} : { body: "abc", headers: { "content-type": "image/png" } }) });
const 参 = (v: object) => ({ params: Promise.resolve(v) }) as never;
const 话 = async (r: Response) => [r.status, ((await r.json()) as { error?: string }).error];
let 附件 = "";

beforeAll(async () => {
  停(""); await resetDb();
  附件 = (await db.attachment.create({ data: { paymentId: "p1", name: "编的.png", mime: "image/png", size: 3, sha256: "x" } })).id;
});
beforeEach(() => 停(""));
afterAll(async () => { 停(""); await resetDb(); await db.$disconnect(); });

it("停付财务：传凭证、低价同意、签好件、核对表、批次附件、删财务附件都回停用话，附件一行不多不少", async () => {
  停("财务");
  const 们 = [
    (await import("@/app/api/proof-attachments/route")).POST(求("paymentId=p1&name=a.png")),
    (await import("@/app/api/finance/price-agree/route")).POST(求("projectId=p1&logId=l1&name=a.png")),
    (await import("@/app/api/finance/contract-change/route")).POST(求("id=c1&name=a.png")),
    (await import("@/app/api/invoicing/recon/route")).POST(求()),
    (await import("@/app/api/attachments/route")).POST(求("settleId=s1&name=a.png")),
    (await import("@/app/api/attachments/route")).POST(求("settleReceiptId=s1&name=a.png")),
  ];
  for (const r of await Promise.all(们)) expect(await 话(r)).toEqual([403, 停用话("财务")]);
  const { DELETE, GET } = await import("@/app/api/attachments/[id]/route");
  expect(await 话(await DELETE(求("", "DELETE"), 参({ id: 附件 })))).toEqual([403, 停用话("财务")]);
  expect(await db.attachment.count()).toBe(1);
  expect((await GET(求("", "GET"), 参({ id: 附件 }))).status).not.toBe(403); // 旧附件照常能下
});

it("续费后传凭证不再回停用话", async () => {
  const r = await (await import("@/app/api/proof-attachments/route")).POST(求("paymentId=p1&name=a.png"));
  expect((await 话(r))[1]).not.toBe(停用话("财务"));
});

it("停付教练：开始、传片、传完、提交、重试、接着录、改稿、发出、放弃、丢段、挂上、贴纪要都回停用话；进度照常能看", async () => {
  停("教练");
  const id = 参({ id: "r1", seg: "0", seq: "0" });
  const 们 = [
    (await import("@/app/api/coach-rec/start/route")).POST(求()),
    (await import("@/app/api/coach-rec/[id]/chunk/[seg]/[seq]/route")).PUT(求("", "PUT"), id),
    (await import("@/app/api/coach-rec/[id]/finish/route")).POST(求(), id),
    (await import("@/app/api/coach-rec/[id]/submit/route")).POST(求(), id),
    (await import("@/app/api/coach-rec/[id]/retry/route")).POST(求(), id),
    (await import("@/app/api/coach-rec/[id]/resume/route")).POST(求(), id),
    (await import("@/app/api/coach-rec/[id]/draft/route")).POST(求(), id),
    (await import("@/app/api/coach-rec/[id]/send/route")).POST(求(), id),
    (await import("@/app/api/coach-rec/[id]/abandon/route")).POST(求(), id),
    (await import("@/app/api/coach-rec/[id]/drop/route")).POST(求(), id),
    (await import("@/app/api/coach-rec/follow/attach/route")).POST(求()),
    (await import("@/app/api/coach-rec/follow/route")).POST(求()),
  ];
  for (const r of await Promise.all(们)) expect(await 话(r)).toEqual([403, 停用话("教练")]);
  const 进度 = await (await import("@/app/api/coach-rec/[id]/status/route")).GET(求("", "GET"), id);
  expect((await 话(进度))[1]).not.toBe(停用话("教练"));
});
