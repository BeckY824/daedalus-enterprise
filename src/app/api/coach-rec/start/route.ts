import { 开始录音 } from "@/lib/enterprise/recording/rec-db";
import { 拦点评, 先过, 回, 停付拒 } from "@/packs/coach/ui/api/coach-rec/common";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * 开始一条录音（11-22 录音点评 PR2）：{ projectId, sourceKind: "上传" | "网页录" | "飞书原生录", fileName?, bytes?, mime? }。
 * 用途（T-0519）：不带 = 点评；"沟通" = 记沟通时录的，权限换成能在这个项目记沟通的人（follow-rec.ts）。其余步骤从库里读用途，不收。
 * 传文件要报文件名和大小（≤200MB）。填写人 = 当前登录的人，不收 authorId。权限 = 对这个项目能发主题（lib/enterprise/recording/rec.ts）
 */
export async function POST(req: Request) {
  const me = await 先过();
  if (me instanceof Response) return me;
  const 停 = 停付拒();
  if (停) return 停;
  const 体 = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!体 || typeof 体 !== "object") return Response.json({ error: "参数不对" }, { status: 400 });
  const 拦 = await 拦点评(me, { 用途: 体.用途 });
  if (拦) return 拦;
  return 回(await 开始录音(me, { 用途: 体.用途, projectId: 体.projectId, sourceKind: 体.sourceKind, fileName: 体.fileName, bytes: 体.bytes, mime: 体.mime, 令牌: 体.令牌 }));
}
