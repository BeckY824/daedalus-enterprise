/** 手填原因的门槛和开关（T-1041）：只在服务端用，算好传给组件（客户端里 新功能开着 恒为假）。在事务外读 */
import { prisma } from "@/lib/prisma";
import { 能力表, 新功能开着 } from "@/lib/capability";
import { 读占位词, 按行造词表, 判定词表键们 } from "./tri-state-db";
import { 设置原值们 } from "@/lib/settings";
import { 记交接痕起点 } from "@/lib/capability-store";
import { 原因门槛of, 核手填原因, 规整手填原因, type 原因来源, type 原因门槛 } from "./reason-text";

export const 原因填写开着 = (): boolean => 新功能开着(能力表.原因填写);
export const 读原因门槛 = async (): Promise<原因门槛> => {
  // 开关可能是脚本直接写库打开的，没走 写能力开关：认出开着时补记交接痕起点（只记头一次，两人同时只成一条）。记不上 = 按没切换过走旧读法
  if (原因填写开着()) await 记交接痕起点().catch((e) => console.warn("[原因填写] 交接痕起点没记上：", e));
  return 原因门槛of((await 读占位词(prisma)).首条);
};

/** 页面渲染下发给框子用的门槛：和上面同一份词表造法，但走设置缓存、不单发一句（写入核对仍用 读原因门槛 现读） */
export const 页面原因门槛 = async (): Promise<原因门槛> => {
  if (原因填写开着()) await 记交接痕起点().catch((e) => console.warn("[原因填写] 交接痕起点没记上：", e));
  const 行们 = [...(await 设置原值们(判定词表键们))].map(([key, value]) => ({ key, value }));
  return 原因门槛of(按行造词表(行们).首条);
};

/** 原来可以不写的原因（转让）：开关关着回 null（照旧认字典项）；开着时空着 = 不写，写了按手填核 */
export async function 收可不填原因(写: unknown, 来源: 原因来源): Promise<{ ok: true; 值: string | null } | { ok: false; error: string } | null> {
  if (!原因填写开着()) return null;
  const 门槛 = await 读原因门槛();
  if (typeof 写 !== "string" || !规整手填原因(写)) return { ok: true, 值: null };
  return 核手填原因(写, 门槛, 来源);
}
