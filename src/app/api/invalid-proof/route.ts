import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma, defaultClient } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 存附件, 删附件 } from "@/lib/biz-core/attachments";
import { 附件上限字节, 超限说明, 规整文件名, 读大小, 是图片 } from "@/lib/attachment-rules";
import { 读体 } from "@/lib/attachment-body";
import { 有规矩 } from "@/lib/house-rules";
import { 视图拒绝响应 } from "@/lib/biz-core/view-as";
import { getBusiness } from "@/lib/business";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能管公海, 没设业务角色, 只读角色, 只看的人, 只看换话 } from "@/lib/biz-core/permissions";
import { 公海按线拦 } from "@/lib/biz-core/pool-line-guard";
import { 能管项目 } from "@/lib/biz-core/project-can";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 上传「客户终止凭证」（E-637 新口径）：无效原因「销售自述客户终止、无沟通佐证」下，最近一条沟通没附件时的另一条路。
 * POST ?customerId=（公海标无效，客户在公海里，不用领取）或 ?projectId=（改项目节点、终止进程、线索初判）&name=文件名，请求体 = 文件字节。
 * 只收图片和 PDF（聊天截图、公告、通话记录截图、客户书面回复）。能标无效的人才能传：公海 = 能管公海（销管、总管理，业务线照标无效那一道）；
 * 项目 = 能改这个项目节点的人（能管项目）。回 { 凭证: { id, name, mime, size } }，提交标无效时把 id 带上；一份只能挂一位客户一次，一天内没提交就作废。
 * 凭证不进沟通表、不算任何人的沟通；上传记一条操作记录「上传客户终止凭证」。读取、删除见 api/attachments/access.ts 认凭证附件
 */
const 不存 = { "Cache-Control": "no-store" };
const 每人每客户最多待用 = 5;
const 收的类型 = new Set(["application/pdf"]);

export async function POST(req: Request) {
  const 我 = await getCurrentUser();
  if (!我) return NextResponse.json({ error: "请先登录" }, { status: 401 });
  const 拒 = await 视图拒绝响应();
  if (拒) return 拒;
  if (!有规矩("财务") || (await getBusiness()).projectMode !== true) return NextResponse.json({ error: "此版本未开放" }, { status: 404 });
  const q = new URL(req.url).searchParams;
  const 好 = (s: string | null): s is string => !!s && /^[\w-]{1,64}$/.test(s);
  const 客户参 = q.get("customerId");
  const 项目参 = q.get("projectId");
  if ((好(客户参) ? 1 : 0) + (好(项目参) ? 1 : 0) !== 1) return NextResponse.json({ error: "参数不对" }, { status: 400 });

  const org = await 权限组织();
  if (!org || 没设业务角色(org, 我.id)) return NextResponse.json({ error: "你还没有业务角色，不能改数据，请找总管理设置" }, { status: 403 });
  if (只读角色(我, org) || 只看的人(org, 我.id)) return NextResponse.json({ error: "你现在只能看，不能上传" }, { status: 403 });
  let customerId: string;
  let projectId: string | null = null;
  if (好(客户参)) {
    if (!能管公海(我, org)) return NextResponse.json({ error: "只有总管理和销售管理能标无效客户" }, { status: 403 });
    const c = await defaultClient.customer.findFirst({ where: { id: 客户参, deletedAt: null, pool: { isNot: null } }, select: { id: true, poolInvalidAt: true } });
    if (!c) return NextResponse.json({ error: "这位客户不在公海里，刷新看看" }, { status: 404 });
    const 别线 = await 公海按线拦(prisma, 我, org, { 客户: [c.id] }, "标无效");
    if (别线) return NextResponse.json({ error: 别线 }, { status: 403 });
    customerId = c.id;
  } else {
    const p = await prisma.project.findFirst({ where: { id: 项目参! }, select: { id: true, customerId: true, ownerId: true, pooledAt: true } });
    if (!p) return NextResponse.json({ error: "这个项目已经不在了，刷新看看" }, { status: 404 });
    if (!能管项目(我, p, org)) return NextResponse.json({ error: p.pooledAt ? "这个项目在公海里，先领取再改" : 只看换话(org, 我.id, "只有项目负责人能改") }, { status: 403 });
    customerId = p.customerId;
    projectId = p.id;
  }
  if (await defaultClient.entInvalidProof.count({ where: { customerId, createdById: 我.id, usedAt: null } }) >= 每人每客户最多待用) {
    return NextResponse.json({ error: "还有几份没用上的凭证，先删掉不要的再传" }, { status: 400 });
  }

  const 名 = 规整文件名(q.get("name") ?? "");
  const 说的 = Number(req.headers.get("content-length") ?? 0);
  const 超 = 超限说明(名, 说的);
  if (超) return NextResponse.json({ error: 超 }, { status: 413 });
  const mime = (req.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!是图片(mime) && !收的类型.has(mime)) return NextResponse.json({ error: `「${名}」不是图片或 PDF，客户终止凭证只收聊天截图、公告、通话记录截图、书面回复这类图片和 PDF` }, { status: 415 });
  const 体 = await 读体(req);
  if (!体) return NextResponse.json({ error: `「${名}」是空文件` }, { status: 400 });
  if ("超了" in 体) return NextResponse.json({ error: `「${名}」超过 ${读大小(附件上限字节)}，传不上去` }, { status: 413 });

  const 整数 = (s: string | null) => { const n = Number(s); return s && Number.isInteger(n) && n > 0 && n < 100000 ? n : null; };
  // 附件行不挂任何父记录（清孤儿认凭证表），tag 标出来方便排查
  const a = await 存附件(prisma, { 挂在: {} as never, name: 名, mime, 字节: 体, width: 整数(q.get("w")), height: 整数(q.get("h")), userId: 我.id, tag: "终止凭证" });
  let 凭证;
  try {
    // 收文件要一会儿，其间项目可能换了客户（或撤销了换客户）：落库时按项目这一刻的客户记，不落在换之前那位名下（T-0767）
    凭证 = await defaultClient.$transaction(async (tx) => {
      const 现 = projectId ? await tx.project.findUnique({ where: { id: projectId }, select: { customerId: true } }) : null;
      return tx.entInvalidProof.create({ data: { customerId: 现?.customerId ?? customerId, projectId, attachmentId: a.id, createdById: 我.id } });
    });
  } catch (e) {
    await 删附件(prisma, a.id);
    throw e;
  }
  await recordAudit({ user: 我, action: "create", entity: "Attachment", entityId: a.id, summary: `上传客户终止凭证「${名}」（${读大小(a.size)}）`, detail: { customerId, ...(projectId ? { projectId } : {}), 附件: a.id, 名字: 名, 大小: a.size } });
  return NextResponse.json({ 凭证: { id: 凭证.id, name: a.name, mime: a.mime, size: a.size, attachmentId: a.id } }, { headers: 不存 });
}
