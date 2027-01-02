import { 附件名公海码, 附件客户在公海 } from "@/lib/biz-core/pool-attach-name";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma, defaultClient } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 看全部, 凭证写 } from "@/lib/team-scope";
import { 列附件, 存附件, 清孤儿 } from "@/lib/biz-core/attachments";
import { 打不开的名片 } from "@/lib/enterprise/card-photo-mask";
import { 附件上限字节, 每条最多, 超限说明, 规整文件名, 读大小, 不收说明, 是沟通附件类型, 纪要原文分类, 原文功能已关话, 收所有文件, 猜音频类型 } from "@/lib/attachment-rules";
import { 读归属, 认父记录, 签好件看不了 } from "./access";
import { 读体 } from "@/lib/attachment-body";
import { 已有纪要原文, 存纪要原文 } from "@/lib/enterprise/follow-original";
import { 沟通录音开着 } from "@/lib/enterprise/follow-rec";
import { 记无效标记 } from "@/lib/enterprise/meaningless-dup";
import { 附件落库后重算停表 } from "@/lib/enterprise/reply-overdue";
import { 存沟通后重算三态 } from "@/lib/enterprise/tri-state-db";
import { 凭票认首条沟通 } from "@/lib/enterprise/first-follow-ticket";
import { 首条附件票头 } from "@/lib/attachment-rules";
import { 有规矩 } from "@/lib/house-rules";
import { 正在切换视图, 视图拒绝响应 } from "@/lib/biz-core/view-as";
import { 是附件分类, 是项目附件分类, 算必填的项目附件分类 } from "@/lib/biz-core/customer-v2";
import { 项目口 } from "@/packs/project-steps";
import { 附件口 } from "@/packs/attachment-steps";
import { 记这个项目的自动推进 } from "@/lib/project/auto-advance";
import { 包停了, 停用话 } from "@/lib/packs-off";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 商机的附件（2026-10-22 D-24），企业版还有线索 / 联系人（联系人附件 10-28）、项目（P11 10-29）。
 * 这一版除了项目只收图片（不是图片回 415，见 attachment-rules 只收图片 / 收所有文件）。
 *   GET  ?opportunityId=|leadId=|contactId=|projectId=  → { 附件: [...] }
 *   POST ?opportunityId=|leadId=|contactId=|projectId=&name=&w=&h=  body = 文件原始字节（图片在界面上已经压过），Content-Type = 文件类型
 * 取文件、删除在 [id]/route.ts。
 * 企业版联系人附件分两格（2026-10-29 定稿 P5 第 24 条）：再带 &tag=名片|相册。GET 只列这一格（相册连没分类的老附件），
 * POST 记上这一格。项目附件分格（10-31）：&tag=合同|方案|验收报告|其它，规矩同上（其它连没分类的老附件）；传了合同附件、项目方案、验收报告，项目配了节点必填就顺手推一次。
 * 别的父记录、个人版不认 tag（带了也不管）。
 * 企业版沟通记录（10-31 F-跟进-07）：?followUpId= 收截图和录音，权限见 access.ts 认沟通
 * 平台结算批次（T-1056）：?settleId= 批次的附件，?settleReceiptId= 某一次到账的凭证，什么文件都收，只给财务和系统管理员
 */

/** 这次请求认的分类：企业版、挂在联系人上是 名片 / 相册 之一，挂在项目上是 合同 / 方案 / 验收报告 / 其它 之一；否则 null。带了认不出的值 → 错 */
function 读分类(q: URLSearchParams, 挂在: object): { 值: string | null } | { 错: string } {
  const t = q.get("tag");
  if (!t || !有规矩("权限")) return { 值: null };
  // 线索上的附件不分格，只记认出来的名片：转成联系人以后还认得出
  if ("leadId" in 挂在) return { 值: t === "名片" ? t : null };
  if ("contactId" in 挂在) return 是附件分类(t) ? { 值: t } : { 错: "附件分类不对" };
  if ("projectId" in 挂在) return 是项目附件分类(t) ? { 值: t } : { 错: "附件分类不对" };
  if ("followUpId" in 挂在) return t === "普通" ? { 值: null } : 是沟通附件类型(t) || t === 纪要原文分类 ? { 值: t } : { 错: "附件类型不对" };
  return { 值: null };
}

const 不存 = { "Cache-Control": "no-store" };

export async function GET(req: Request) {
  const 我 = await getCurrentUser();
  if (!我) return NextResponse.json({ error: "请先登录" }, { status: 401 });
  const 挂在 = 读归属(new URL(req.url).searchParams);
  if (!挂在) return NextResponse.json({ error: "参数不对" }, { status: 400 });
  const 父 = await 认父记录(挂在, false);
  if ("错" in 父) return NextResponse.json({ error: 父.错 }, { status: 父.状态 });
  // 顺手清一下孤儿（一小时最多一次）：看全部——业务员看不到的商机不等于没了
  if (!(await 正在切换视图())) void 看全部(() => 清孤儿(defaultClient));
  const 分类 = 读分类(new URL(req.url).searchParams, 挂在);
  if ("错" in 分类) return NextResponse.json({ error: 分类.错 }, { status: 400 });
  // 项目附件里的改合同签好件：看不了合同的人列表里没有
  const 列哪些 = "projectId" in 挂在 && (await 签好件看不了(挂在.projectId)) ? { ...挂在, contractChangeId: null } : 挂在;
  const 列 = 附件名公海码(await 列附件(prisma, 列哪些, undefined, 分类.值, 父.只本人传的), !!父.只本人传的 || (await 附件客户在公海("settleId" in 挂在 || "settleReceiptId" in 挂在 ? {} : 挂在)));
  const 挡 = "contactId" in 挂在 || "leadId" in 挂在 ? await 打不开的名片(我.id, 列.map((a) => a.id)) : null;
  return NextResponse.json({ 附件: 挡?.size ? 列.map((a) => (挡.has(a.id) ? { ...a, 打不开: true } : a)) : 列 }, { headers: 不存 });
}

const 整数 = (s: string | null) => {
  const n = Number(s);
  return s && Number.isInteger(n) && n > 0 && n < 100000 ? n : null;
};

export async function POST(req: Request) {
  const 我 = await getCurrentUser();
  if (!我) return NextResponse.json({ error: "请先登录" }, { status: 401 });
  const 拒 = await 视图拒绝响应();
  if (拒) return 拒;
  const q = new URL(req.url).searchParams;
  const 挂在 = 读归属(q);
  if (!挂在) return NextResponse.json({ error: "参数不对" }, { status: 400 });
  // 平台批次、到账凭证是财务的东西，存的是公共附件表（T-1906）；客户、项目、沟通的附件是底座的，照常传
  if (("settleId" in 挂在 || "settleReceiptId" in 挂在) && 包停了("财务")) return NextResponse.json({ error: 停用话("财务") }, { status: 403 });
  const 分类 = 读分类(q, 挂在);
  if ("错" in 分类) return NextResponse.json({ error: 分类.错 }, { status: 400 });
  const 名 = 规整文件名(q.get("name") ?? "");
  // 先看它自己报的大小：超了直接说超了多少，不用等传完
  const 说的 = Number(req.headers.get("content-length") ?? 0);
  const 超 = 超限说明(名, 说的);
  if (超) return NextResponse.json({ error: 超 }, { status: 413 });
  const 报的 = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  // 录音：有的浏览器传 m4a / amr 时类型是空或 octet-stream，按扩展名补上（只有沟通记录收录音）
  const mime = ("followUpId" in 挂在 && (!报的 || 报的 === "application/octet-stream") ? 猜音频类型(名) : null) ?? (报的 || "application/octet-stream");
  const 不收 = 不收说明(名, mime, 挂在, 分类.值);
  const 叫个 = 收所有文件(挂在) || "followUpId" in 挂在 ? "个附件" : "张图片";
  const 量词 = 叫个[0];
  if (不收) return NextResponse.json({ error: 不收 }, { status: 415 });

  // 建档时首条沟通的附件（11-18）：带着建档那一下签的票、是录入人本人，就认；票不对照原规矩（access.ts 不放宽）
  const 凭票 = "followUpId" in 挂在 ? await 凭票认首条沟通(req.headers.get(首条附件票头), 我.id, String(挂在.followUpId)) : null;
  const 父 = 凭票 ?? await 认父记录(挂在, true);
  if ("错" in 父) return NextResponse.json({ error: 父.错 }, { status: 父.状态 });
  // 贴纪要的原文一条沟通只留一份：已经有了就回那一份（T-0519）
  const 原文挂在 = "followUpId" in 挂在 && 分类.值 === 纪要原文分类 ? String(挂在.followUpId) : null;
  const 已有 = 原文挂在 && (await 已有纪要原文(原文挂在));
  if (已有) return NextResponse.json({ 附件: 已有 }, { headers: 不存 });
  if (原文挂在 && !(await 沟通录音开着())) return NextResponse.json({ error: 原文功能已关话 }, { status: 409 });
  // 平台结算批次（T-1056）：到账凭证也记上批次编号，100 个按整批数
  const 批 = "批次id" in 父 ? (父.批次id as string | undefined) : undefined;
  if (await prisma.attachment.count({ where: 批 ? { settleId: 批 } : 挂在 }) >= 每条最多) {
    return NextResponse.json({ error: `一条最多挂 ${每条最多} ${叫个}，先删掉几${量词}不要的` }, { status: 400 });
  }

  const 体 = await 读体(req);
  if (!体) return NextResponse.json({ error: `「${名}」是空文件` }, { status: 400 });
  if ("超了" in 体) return NextResponse.json({ error: `「${名}」超过 ${读大小(附件上限字节)}，传不上去` }, { status: 413 });

  const 存 = (db = prisma) => 存附件(db, { 挂在: 批 ? ({ ...挂在, settleId: 批 } as typeof 挂在) : 挂在, name: 名, mime, 字节: 体, width: 整数(q.get("w")), height: 整数(q.get("h")), userId: 我.id, tag: 分类.值 });
  // 财务名单里的人业务角色可能是只读管理员，身份上面判过了
  // 验收报告（T-1056）：和记「验收」事件同一事务，「验收后 N 天」的段跟着算应收日
  const a = 原文挂在 ? await 存纪要原文({ followUpId: 原文挂在, name: 名, mime, 字节: 体, userId: 我.id }) : await (批 ? 凭证写(() => 存()) : 分类.值 === "验收报告" && "projectId" in 挂在 ? 附件口.带验收事件(String(挂在.projectId), new Date(), 存) : 存());
  if (!a) return NextResponse.json({ 附件: await 已有纪要原文(原文挂在!) }, { headers: 不存 }); // 同时来的另一次先存上了，留痕也由它记
  await recordAudit({ user: 我, action: "create", entity: "Attachment", entityId: a.id, summary: `给${父.叫法}加了${分类.值 ? `${分类.值}「${名}」` : `${收所有文件(挂在) || "followUpId" in 挂在 ? "附件" : "图片"}「${名}」`}（${读大小(a.size)}）`, detail: { ...挂在, 名字: 名, 大小: a.size, ...(分类.值 ? { 分类: 分类.值 } : {}) } });
  // E-843：录音 / 通话记录是保存沟通以后才传的，传上了重算一次计时链的停表（没配、没链都不影响这次上传）
  if ("followUpId" in 挂在) { await 附件落库后重算停表(String(挂在.followUpId)); await 记无效标记(prisma, String(挂在.followUpId)).catch(() => null); await 附件后重算三态钟(String(挂在.followUpId)); }
  // 合同附件、项目方案、验收报告是节点必填之一：传上了就按必填推一次（推不动 / 没配都不影响这次上传）
  const 推进 = 分类.值 && 算必填的项目附件分类.includes(分类.值) && "projectId" in 挂在 ? await 项目口.合同附件后推进(我, String(挂在.projectId)).catch(() => []) : [];
  if (推进.length && "projectId" in 挂在) await 记这个项目的自动推进(我, String(挂在.projectId), 推进);
  return NextResponse.json({ 附件: a, ...(推进.length ? { 自动推到: 推进 } : {}) }, { headers: 不存 });
}

/** E-864：附件是保存沟通以后才传的，只带录音 / 通话记录 / 聊天记录文件的沟通要等附件落库才算有效，传上了重算这位客户的三态钟（列表状态不等夜扫）；出错吞掉，不能让上传说成失败 */
async function 附件后重算三态钟(followUpId: string): Promise<void> {
  try {
    // 权限上面认过了，按 id 取全：只负责项目的人看不到客户，限定读会读空、漏算（T-0806）
    const f = await 看全部(() => prisma.followUp.findUnique({ where: { id: followUpId }, select: { customerId: true } }));
    await 存沟通后重算三态(f?.customerId);
  } catch (e) {
    console.error("附件上传后重算三态失败", e);
  }
}
