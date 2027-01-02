import { 公海附件名, 附件客户在公海 } from "@/lib/biz-core/pool-attach-name";
import { 附件口 } from "@/packs/attachment-steps";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { 看全部, 凭证写 } from "@/lib/team-scope";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 附件文件, 删附件, 确保文件 } from "@/lib/biz-core/attachments";
import { 纪要原文给人看 } from "@/lib/enterprise/follow-rec-saved";
import { 是附件编号, 是图片, 是音频, 纪要原文分类, 读大小, 名片打不开话 } from "@/lib/attachment-rules";
import { 打不开的名片 } from "@/lib/enterprise/card-photo-mask";
import { 解析范围 } from "@/lib/http-range";
import { 认附件父记录, 认凭证附件 } from "../access";
import { 视图拒绝响应 } from "@/lib/biz-core/view-as";
import { 记无效标记 } from "@/lib/enterprise/meaningless-dup";
import { 附件落库后重算停表 } from "@/lib/enterprise/reply-overdue";
import { 存沟通后重算三态 } from "@/lib/enterprise/tri-state-db";
import { 包停了, 停用话 } from "@/lib/packs-off";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 一个附件：GET / HEAD 取文件（缩略图、看大图、网页上下载），DELETE 删掉。
 * 只有图片按原类型给、能在页面里显示；别的一律当下载（application/octet-stream + attachment）：
 * 有人传个 .html / .svg 进来，在本站打开就能跑脚本。
 * 沟通记录的录音（F-跟进-07）也按原类型给（页面上的 <audio> 要能播、能拖进度），照旧带 sandbox + nosniff，
 * 白名单里的音频类型（attachment-rules 是音频）浏览器不会当网页跑
 */

type 参数 = { params: Promise<{ id: string }> };

async function 取(id: string, 要改: boolean | "删") {
  if (!是附件编号(id)) return { 错: "找不到这个附件", 状态: 404 } as const;
  const a = await prisma.attachment.findFirst({ where: { id } });
  if (!a) return { 错: "这个附件已经不在了，刷新看看", 状态: 404 } as const;
  const 父 = (await 附件口.认凭证挂件(a, 要改)) ?? (await 认凭证附件(a.id, 要改)) ?? await 认附件父记录(a, 要改);
  if ("错" in 父) return 父;
  return { a, 叫法: 父.叫法, 删依据: 父.删依据, 只本人传的: "只本人传的" in 父 && !!父.只本人传的 };
}

async function 出(req: Request, ctx: 参数, 只要头: boolean): Promise<Response> {
  const 我 = await getCurrentUser();
  if (!我) return new Response("Unauthorized", { status: 401 });
  const id = (await ctx.params).id;
  let r = await 取(id, false);
  // 财务看不到这个客户时，待办上这一条的原件照样能看（T-1240）；删改不走这里
  if ("错" in r && r.状态 === 404 && 是附件编号(id)) {
    const a = await 附件口.待办原件(我, id);
    if (a) r = { a, 叫法: "财务待办原件", 删依据: undefined, 只本人传的: false };
  }
  if ("错" in r) return new Response(r.错, { status: r.状态 });
  const { a } = r;
  // 名片原图：看的人电话打码就不给（P-教练-05）；在 304 之前判，旧缓存也拿不到
  if ((await 打不开的名片(我.id, [a.id])).size) return new Response(名片打不开话, { status: 403 });
  const 图 = 是图片(a.mime);
  // ?download：页面上「下载」那个链接要存成文件，不在浏览器里打开
  const 原样 = 图 || (!!a.followUpId && 是音频(a.mime));
  // 切换视图（只读预览）不把文件带走：页面里看图、播录音放行，下载一律 403
  if (!原样 || new URL(req.url).searchParams.has("download")) {
    const 拒 = await 视图拒绝响应();
    if (拒) return 拒;
  }
  const 文件 = await 确保文件(a.id);
  if (文件 === "还在上传") return new Response("对方还在上传，稍后再看", { status: 409 });
  let 总: number;
  try { 总 = fs.statSync(附件文件(a.id)).size; } catch { return new Response("文件不在这台电脑上", { status: 404 }); }
  // 存下来的文件名同页面上一把尺：客户在公海就打码。凭证附件挂在回款 / 发票上，那两格先认
  const 打码 = r.只本人传的 || (await 附件客户在公海(await 附件口.凭证所在(a)));
  const 名 = 公海附件名(a.name, 打码);
  // 贴纪要的原文、飞书的聊天原文.txt：里面的号码和录音转写同一把尺打码；整份给，不分段，指纹按给出去的字算
  const 码过 = a.followUpId && (a.tag === 纪要原文分类 || (a.tag === "聊天记录" && a.name === 附件口.原文附件名())) ? Buffer.from(await 纪要原文给人看(我, a.followUpId, fs.readFileSync(附件文件(a.id), "utf8"), 打码), "utf8") : null;
  const 指纹 = 码过 ? createHash("sha256").update(码过).digest("hex") : a.sha256;
  const 头 = new Headers({
    "Content-Type": 原样 ? a.mime : "application/octet-stream",
    "Content-Disposition": `${原样 && !new URL(req.url).searchParams.has("download") ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(名)}`,
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "sandbox",
    // 文件字节不变，但谁能看会变（市场成员看已分出去的项目上的沟通，P-看-20）：每次先回源核权限再用缓存，没变就 304（带 ETag），不再长缓存 immutable
    "Cache-Control": "private, no-cache",
    "Accept-Ranges": "bytes",
    ETag: `"${指纹}"`,
  });
  if (req.headers.get("if-none-match") === `"${指纹}"`) return new Response(null, { status: 304, headers: 头 });
  if (码过) {
    头.set("Accept-Ranges", "none");
    头.set("Content-Length", String(码过.length));
    return new Response(只要头 ? null : new Uint8Array(码过), { headers: 头 });
  }
  const 段 = 解析范围(req.headers.get("range"), 总);
  if (段 === "超出") {
    头.set("Content-Range", `bytes */${总}`);
    return new Response(null, { status: 416, headers: 头 });
  }
  const { 起, 止 } = 段 ?? { 起: 0, 止: 总 - 1 };
  头.set("Content-Length", String(止 - 起 + 1));
  if (段) 头.set("Content-Range", `bytes ${起}-${止}/${总}`);
  const 体 = 只要头 || 总 === 0 ? null : (Readable.toWeb(fs.createReadStream(附件文件(a.id), { start: 起, end: 止 })) as ReadableStream);
  return new Response(体, { status: 段 ? 206 : 200, headers: 头 });
}

export function GET(req: Request, ctx: 参数) {
  return 出(req, ctx, false);
}

export function HEAD(req: Request, ctx: 参数) {
  return 出(req, ctx, true);
}

export async function DELETE(_req: Request, ctx: 参数) {
  const 我 = await getCurrentUser();
  if (!我) return NextResponse.json({ error: "请先登录" }, { status: 401 });
  const 拒 = await 视图拒绝响应();
  if (拒) return 拒;
  const id = (await ctx.params).id;
  // 已经删了（两个窗口、连点）当成功
  if (是附件编号(id) && !(await prisma.attachment.findFirst({ where: { id }, select: { id: true } }))) return NextResponse.json({ ok: true });
  const r = await 取(id, "删");
  if ("错" in r) return NextResponse.json({ error: r.错 }, { status: r.状态 });
  // 回款、发票、合同、低价同意、平台批次上的附件是财务的（T-1906）
  if (包停了("财务") && [r.a.paymentId, r.a.invoiceId, r.a.contractId, r.a.contractChangeId, r.a.priceLogId, r.a.settleId, r.a.settleReceiptId].some(Boolean)) return NextResponse.json({ error: 停用话("财务") }, { status: 403 });
  // 凭证附件：先条件删凭证行（只删没挂上的），删到恰好一行才删文件；这一刻被别处挂上了（0 行）就不删文件
  if (await prisma.entInvalidProof.findUnique({ where: { attachmentId: r.a.id }, select: { id: true } })) {
    const 删了 = await prisma.entInvalidProof.deleteMany({ where: { attachmentId: r.a.id, usedAt: null } });
    if (删了.count !== 1) return NextResponse.json({ error: "凭证已经挂到无效记录上，不能删" }, { status: 409 });
  }
  // 验收报告（T-1157）：删行和应收日对齐同一笔事务；下面那次删附件只剩删文件
  if (r.a.tag === "验收报告" && r.a.projectId && !r.a.priceLogId) await 附件口.删验收报告行({ id: r.a.id, projectId: r.a.projectId, createdAt: r.a.createdAt });
  // 平台批次的附件（T-1056）：财务可能是只读管理员，身份在 取 里判过了
  const 账id = r.a.settleReceiptId;
  if (账id) {
    if (!(await 凭证写(() => 附件口.删到账凭证(r.a.id, 账id)))) return NextResponse.json({ error: 附件口.已确认凭证不能删话() }, { status: 403 });
  } else await (r.a.settleId ? 凭证写(() => 删附件(prisma, r.a.id)) : 删附件(prisma, r.a.id));
  // E-843 / E-848：删沟通附件（聊天记录文件、录音等）以后，这条沟通算不算有效要重判，并覆盖 EntFollowJudgeNote 固化记录（和后传附件同一个函数）
  // 删完以后首条不再有效的，把停了的计时链恢复（从头 30 / 60 / 90）；出错都吞，附件已经删了
  if (r.a.followUpId) {
    await 记无效标记(prisma, r.a.followUpId).catch(() => null);
    await 附件落库后重算停表(r.a.followUpId, new Date(), true);
    // E-864：删的是沟通附件，这条沟通可能不再有效，按 followUpId 查客户重算三态钟（出错吞掉，附件已经删了）
    await 看全部(() => prisma.followUp.findUnique({ where: { id: r.a.followUpId! }, select: { customerId: true } })).then((f) => 存沟通后重算三态(f?.customerId)).catch((e) => console.error("删附件后重算三态失败", e));
  }
  // 沟通附件（P-删-11）：留痕写明谁传的、传了多久、凭什么能删（上传人本人 30 分钟内 / 系统管理员）
  const 沟通 = r.删依据 ? { 上传人: r.a.userId, 上传于: r.a.createdAt.toISOString(), 传后分钟: Math.floor((Date.now() - r.a.createdAt.getTime()) / 60_000), 依据: r.删依据 } : {};
  await recordAudit({ user: 我, action: "delete", entity: "Attachment", entityId: r.a.id, summary: `删了${r.叫法}的附件「${r.a.name}」（${读大小(r.a.size)}）${r.删依据 ? `，${r.删依据}删` : ""}`, detail: { 名字: r.a.name, 大小: r.a.size, ...沟通 } });
  return NextResponse.json({ ok: true });
}
