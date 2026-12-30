/**
 * 销售管理工作台的开关和触发规则设置（二阶段 6.3，E-1201 第二条）。存 Setting 表，不加迁移：
 *   enterprise.cap.coach-desk  整个功能开关 = 能力 key「coach-desk」（lib/capability-data.ts，新增类、现状放行、默认关；与话术库的开关分开）。
 *                              读用 新功能开着()（企业版 + 授权层 + 显式 true），写用 写能力开关()。关 = 页面 404、左栏不出现、动作不收
 *   coach.desk.rules.v1  五条触发规则 { 键: { 开, 天数 } }；没存 / 缺哪条补哪条默认（coach-desk-rules.ts）
 * 谁能改：能改后台设置的人（系统管理员；勾了「不管设置」的不行；切换视图中只读）。每次改写一条审计（前后值）。
 * 没变化不写、不留痕。
 */
import { recordAudit, type Actor } from "@/lib/audit";
import { getSetting, setSetting } from "@/lib/settings";
import { 新功能开着, 授权允许, 能力表 } from "@/lib/capability";
import { 写能力开关, 载入能力开关, 能力键前缀 } from "@/lib/capability-store";
import { 权限组织, 读组织 } from "@/lib/enterprise/org";
import { 能看教练台 } from "@/packs/coach/lib/coach-desk";
import { 能改后台设置 } from "@/lib/enterprise/permissions";
import { 正在切换视图 } from "@/lib/enterprise/view-as";
import { 开关键, 配置键, 解读配置, 规整整份, 触发键们, 触发名, type 触发配置 } from "@/packs/coach/lib/coach-desk-rules";

type 人 = Actor & { role: string };

/** 这个功能在本部署可用（企业版 + 授权层放行）：本文件统一从这一处问；开不开另看 教练台开着 */
const 版本可用 = () => 授权允许(能力表.主管工作台); // 新增类 key 不许经 能力() 读（capability-new-key-guard）；授权允许 = 企业版 + 授权层，不看开关

export async function 教练台开着(): Promise<boolean> {
  if (!版本可用()) return false;
  await 载入能力开关().catch(() => {}); // 进程缓存最多滞后 3 秒：这里先刷到最新，页面 / 动作 / 左栏才不读到旧开关
  return 新功能开着(能力表.主管工作台);
}

export async function 读触发配置(): Promise<触发配置> {
  const { 配置, 坏 } = 解读配置(await getSetting<unknown>(配置键));
  if (坏.length) console.error(`[教练台] ${配置键} 里 ${坏.map((k) => 触发名[k]).join("、")} 存的值不合法，已按默认用`);
  return 配置;
}

export type 教练台设置概况 = { 能改: boolean; 只读原因?: "视图" | "权限"; 开: boolean; 配置: 触发配置 };
type 结果 = { ok: true; 概况: 教练台设置概况 } | { ok: false; error: string };

async function 概况of(me: 人): Promise<教练台设置概况> {
  const 有权 = 能改后台设置(me, await 权限组织());
  const 视图中 = 有权 && (await 正在切换视图());
  return { 能改: 有权 && !视图中, ...(有权 && !视图中 ? {} : { 只读原因: 视图中 ? ("视图" as const) : ("权限" as const) }), 开: await 教练台开着(), 配置: await 读触发配置() };
}

/** 设置页上的卡：只有能改后台设置的人拿得到；不是企业版 / 没这个权限回 null（页面藏了接口也要拦） */
export async function 读教练台设置(me: 人): Promise<教练台设置概况 | null> {
  if (!版本可用()) return null;
  if (!能改后台设置(me, await 权限组织())) return null;
  return 概况of(me);
}

async function 能改(me: 人): Promise<string | null> {
  if (!版本可用()) return "这个功能没有开通";
  if (!能改后台设置(me, await 权限组织())) return "只有系统管理员能改";
  if (await 正在切换视图()) return "切换视图中不能改";
  return null;
}

/** 改整个功能的开关；没变化不留痕 */
export async function 设教练台开关(me: 人, 开: unknown): Promise<结果> {
  const 不能 = await 能改(me);
  if (不能) return { ok: false, error: 不能 };
  if (typeof 开 !== "boolean") return { ok: false, error: "开关只能是开或关" };
  const 旧 = await 教练台开着();
  if (旧 !== 开) {
    await 写能力开关(能力表.主管工作台, 开);
    await recordAudit({ user: me, action: "update", entity: "Setting", entityId: 能力键前缀 + 开关键, summary: `销售管理工作台${开 ? "打开" : "关闭"}`, detail: { 前: 旧, 后: 开 } });
  }
  return { ok: true, 概况: await 概况of(me) };
}

/** 改五条触发规则（开关 + 天数）；整份校验，哪条不合法拒整份；没变化不留痕 */
export async function 设触发配置(me: 人, 交来: unknown): Promise<结果> {
  const 不能 = await 能改(me);
  if (不能) return { ok: false, error: 不能 };
  const 新 = 规整整份(交来);
  if (!新.ok) return 新;
  const 旧 = await 读触发配置();
  const 改的 = 触发键们.filter((k) => 旧[k].开 !== 新.配置[k].开 || 旧[k].天数 !== 新.配置[k].天数);
  if (改的.length) {
    await setSetting(配置键, 新.配置);
    await recordAudit({
      user: me, action: "update", entity: "Setting", entityId: 配置键,
      summary: `销售管理工作台触发规则改了：${改的.map((k) => `${触发名[k]} ${旧[k].开 ? "开" : "关"}${旧[k].天数}天 → ${新.配置[k].开 ? "开" : "关"}${新.配置[k].天数}天`).join("；")}`,
      detail: { 前: 旧, 后: 新.配置 },
    });
  }
  return { ok: true, 概况: await 概况of(me) };
}

/** 左栏要不要出「教练台」：功能开关开着、且这个人有资格看。开关关着 / 不是企业版 / 没资格都是 false（出错也当没有，不拖垮整个壳） */
export async function 教练台入口of(me: { id: string; role?: string | null }): Promise<boolean> {
  try {
    if (!(await 教练台开着())) return false;
    return 能看教练台(me, await 读组织());
  } catch (e) {
    console.error("[教练台] 判左栏入口出错，按没有：", e instanceof Error ? e.message : e);
    return false;
  }
}
