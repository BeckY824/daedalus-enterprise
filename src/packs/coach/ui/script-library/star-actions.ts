"use server";

/**
 * 录音加精的动作（6.3 第三块，12-11）：提名 / 撤销 / 驳回 / 确认 / 读状态 / 读待确认 / 读写确认人设置。
 * 每个动作先看功能开关（话术库 script-library 和录音加精 recording-star 两个都开才开，任一关着：读的回 null / 空，写的一律拒绝），再看视图模式（只读），再交给 packs/coach/lib/recording-star.ts 判权限。
 * 「看不看得到这条录音」用附件接口同一个判定（认附件父记录），在这里注入给库函数。
 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { 读附件 } from "@/lib/pack-read";
import { 不在了 } from "@/lib/not-there";
import { 读组织 } from "@/lib/biz-core/org";
import { 读线部门 } from "@/lib/enterprise/assign-eta";
import { 认附件父记录 } from "@/lib/biz-core/attach-parent-enroll";
import {
  录音加精开着, 读按钮状态, 提名, 撤销提名, 驳回提名, 确认提名, 查待确认, 读确认设置, 存确认设置,
  type 按钮状态, type 待确认行, type 确认角色, type 可见判,
} from "@/packs/coach/lib/recording-star";
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";


type 结果 = { ok: true } | { ok: false; error: string };
const 没开话 = "话术库或录音加精没有开通";
const 文 = (v: unknown) => (typeof v === "string" ? v : "");

const 可见: 可见判 = async (attachmentId) => {
  const a = await 读附件("教练").attachment.findFirst({ where: { id: attachmentId } });
  if (!a) return false;
  return !("错" in (await 认附件父记录(a, false)));
};

async function 门(写: boolean) {
  const me = await requireUser();
  if (!录音加精开着()) return { ok: false, 错: 没开话 } as const;
  if (写 && me.视图由) return { ok: false, 错: "视图模式下不能操作" } as const;
  return { ok: true, me, org: await 读组织() } as const;
}

/** 录音旁按钮的状态；开关关着 / 不是沟通录音 / 看不到 = null（不出按钮） */
export async function 读加精状态(attachmentId: string): Promise<按钮状态 | null> {
  if (包没装("教练")) return null;
  const g = await 门(false); // 未登录在这里直接拒（不吞），读失败才降级成不出按钮
  if (!g.ok) return null;
  try {
    return await 读按钮状态(g.me, g.org, 文(attachmentId), 可见);
  } catch {
    return null;
  }
}

export async function 提名录音(attachmentId: string, 理由: string): Promise<结果> {
  if (包没装("教练")) return { ok: false as const, error: "这个版本没有开通教练" };
  try {
    const g = await 门(true);
    if (!g.ok) return { ok: false, error: g.错 };
    const r = await 提名(g.me, g.org, 文(attachmentId), 文(理由), 可见);
    if (!r.ok) return r;
    revalidatePath("/script-library");
    return { ok: true };
  } catch (e) {
    return 不在了(e);
  }
}

export async function 撤销录音提名(starId: string): Promise<结果> {
  if (包没装("教练")) return { ok: false as const, error: "这个版本没有开通教练" };
  try {
    const g = await 门(true);
    if (!g.ok) return { ok: false, error: g.错 };
    const r = await 撤销提名(g.me, g.org, 文(starId));
    if (r.ok) revalidatePath("/script-library");
    return r;
  } catch (e) {
    return 不在了(e);
  }
}

export async function 驳回录音提名(starId: string, 理由: string): Promise<结果> {
  if (包没装("教练")) return { ok: false as const, error: "这个版本没有开通教练" };
  try {
    const g = await 门(true);
    if (!g.ok) return { ok: false, error: g.错 };
    const r = await 驳回提名(g.me, g.org, 文(starId), 文(理由), new Date(), 可见);
    if (r.ok) revalidatePath("/script-library");
    return r;
  } catch (e) {
    return 不在了(e);
  }
}

export async function 确认录音提名(starId: string, title: string, body: string, sceneId: string | null, bizLine: string | null, 附言?: string): Promise<{ ok: true; 已入库: boolean } | { ok: false; error: string }> {
  if (包没装("教练")) return { ok: false as const, error: "这个版本没有开通教练" };
  try {
    const g = await 门(true);
    if (!g.ok) return { ok: false, error: g.错 };
    const r = await 确认提名(g.me, g.org, 文(starId), { title: 文(title), body: 文(body), sceneId: typeof sceneId === "string" && sceneId ? sceneId : null, bizLine: typeof bizLine === "string" && bizLine ? bizLine : null, 附言: 文(附言) }, new Date(), 可见, await 读线部门());
    if (!r.ok) return r;
    revalidatePath("/script-library");
    return { ok: true, 已入库: true };
  } catch (e) {
    return 不在了(e);
  }
}

export async function 读待确认录音(): Promise<待确认行[]> {
  if (包没装("教练")) return [];
  const g = await 门(false);
  if (!g.ok) return [];
  return 查待确认(g.me, g.org, 可见); // 读失败往外抛：页面说没读出来并给重试，不能当成没有
}

/** 设置页卡用：开关关着回 null（卡不出现） */
export async function 读加精设置(): Promise<{ 角色: 确认角色[] } | null> {
  if (包没装("教练")) return null;
  const g = await 门(false);
  if (!g.ok) return null;
  return 读确认设置();
}

export async function 存加精设置(角色: string[]): Promise<结果> {
  if (包没装("教练")) return { ok: false as const, error: "这个版本没有开通教练" };
  if (包停了("教练")) return { ok: false as const, error: 停用话("教练") };
  try {
    const g = await 门(true);
    if (!g.ok) return { ok: false, error: g.错 };
    return await 存确认设置(g.me, g.org, { 角色 });
  } catch (e) {
    return 不在了(e);
  }
}
