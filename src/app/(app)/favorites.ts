"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { getSetting, setSetting } from "@/lib/settings";
import { 系统写 } from "@/lib/team-scope";
import { 正在切换视图, 视图票失效, 视图只读错误 } from "@/lib/enterprise/view-as";
import { 视图收藏话, 视图星标话, 视图失效话 } from "@/lib/enterprise/view-as-words";

/** 切换视图时不让改收藏的那一句；票失效了提示刷新 */
const 收藏拒话 = async (话 = 视图收藏话) => ((await 视图票失效()) ? 视图失效话 : 话);
import { 项目收藏键 as 项目键, 点得开的项目, 备好星标 } from "@/lib/enterprise/favorites";

/**
 * 客户星标、收藏的项目（2026-10-02 客户收藏，11-02 加项目；T-0553 客户改叫星标、不进左栏）。
 * 客户星标存 CustomerStar 表（不限数量）；项目收藏存 Setting，一人一份（键带用户 id，上限 8）。同事各收各的，不互相看见。
 * 不在客户表上加列，因为这是个人偏好，不是客户数据（不该同步、不该进导出）。
 * 只存 id；名字每次从库里现查，客户改了名左栏跟着变，删了的自然消失。
 */
const 上限 = 8;

type 结果 = { ok: true; 收藏了: boolean } | { ok: false; error: string };

/**
 * 切换视图时不替被看的人改，回一句话。只读管理员照存：收藏是他自己的偏好，不算改业务数据，
 * 所以写这一步走 系统写（不然 只读拦 抛错，整页崩成错误边界）。
 */
async function 存(write: () => Promise<unknown>, 重取 = "/"): Promise<void> {
  // 调用方已先回过话；这里再兜一道：系统写 前必须先问过切换视图（ent-view-as-scan.test.ts 静态守卫）
  if (await 正在切换视图()) throw new 视图只读错误(await 收藏拒话());
  await 系统写(write);
  // 项目收藏在左栏（layout 客户端导航不重算），要从根上重新取；客户星标只在客户列表和客户页
  revalidatePath(重取, "layout");
}

/**
 * 客户星标点亮 / 点灭（T-0553）。要亮 = 页面想要的结果：两个窗口先后点「点亮」结果还是亮着，不会互相翻掉；不给 = 翻一下。
 * 一位客户一行一行地写，不整份读改写；点灭只记时刻不删行。只写星标表，不动公海计时、不写跟进
 */
export async function 切换收藏(customerId: string, 要亮?: boolean): Promise<结果> {
  const user = await requireUser();
  if (await 正在切换视图()) return { ok: false, error: await 收藏拒话(视图星标话) };
  const 有 = await prisma.customer.findUnique({ where: { id: customerId }, select: { id: true } });
  if (!有) return { ok: false, error: "这位客户已经不在了" };
  if (!(await 备好星标(user.id))) return { ok: false, error: "没存上，再点一次试试" };
  const 键 = { userId: user.id, customerId, openMark: 1 };
  const 收藏了 = 要亮 ?? !(await prisma.customerStar.findFirst({ where: 键, select: { id: true } }));
  await 存(() =>
    收藏了
      ? prisma.customerStar.upsert({ where: { userId_customerId_openMark: 键 }, create: { ...键, onAt: new Date() }, update: {} })
      : prisma.customerStar.updateMany({ where: 键, data: { openMark: null, offAt: new Date() } }),
  "/customers");
  return { ok: true, 收藏了 };
}

/** 收藏 / 取消项目。点不开的项目（删了、不归他看了、进公海要回避的）不占名额 */
export async function 切换项目收藏(projectId: string): Promise<结果> {
  const user = await requireUser();
  if (await 正在切换视图()) return { ok: false, error: await 收藏拒话() };
  const 记着的 = ((await getSetting<string[]>(项目键(user.id))) ?? []).filter((x) => typeof x === "string");
  const 能开 = new Set((await 点得开的项目(user, [...new Set([projectId, ...记着的])])).map((p) => p.id));
  const 旧 = 记着的.filter((x) => 能开.has(x));
  // 已经收藏着的点得开才走到「取消」；点不开的本来就从名单里剔了，再报不在了
  if (!能开.has(projectId)) return { ok: false, error: "这个项目已经不在了" };
  const 收藏了 = !旧.includes(projectId);
  const 新 = 收藏了 ? [projectId, ...旧].slice(0, 上限) : 旧.filter((x) => x !== projectId);
  await 存(() => setSetting(项目键(user.id), 新));
  return { ok: true, 收藏了 };
}
