/**
 * 渠道运营换人时这一单归哪位（T-1629 乙，《撞单渠道归属和奖励》第三部分）。纯函数：历任和时刻全从入参来。
 * 一律按北京日历比「天」，按成交那天算。
 * 试用期：没记转正日的，接手满 3 个月那天转正；记了的按记的，但不早于满 2 个月、不晚于满 3 个月。
 */
import { beijingDay } from "@/lib/business-clock";
import { 加月 } from "@/lib/enterprise/tri-state";

export type 任期 = {
  人: string;
  接手时刻: number;
  转正时刻: number | null;
  /** 还在这个渠道传 null。原因是离职时，时刻填离职那天（先换渠道、后来才离职的也填离职那天） */
  离开: { 原因: "离职" | "换渠道"; 时刻: number } | null;
};

/** 归 为 null 就是「由部门分配」 */
export type 运营归属 = { 归: string | null; 理由: string; 提示?: string };

const 日 = (t: number) => beijingDay(new Date(t));

export function 判运营(历任: readonly 任期[], 线索时刻: number, 成交时刻: number): 运营归属 {
  const 表 = [...历任].sort((a, b) => a.接手时刻 - b.接手时刻);
  const 线 = 日(线索时刻);
  const 成 = 日(成交时刻);
  const 提示 = new Set<string>();
  const 出 = (归: string | null, 理由: string): 运营归属 => ({
    归,
    理由: 归 === null ? `由部门分配：${理由}` : 理由,
    ...(提示.size ? { 提示: [...提示].join("；") } : {}),
  });
  const 缺段 = () =>
    出(null, 表.length ? `缺 ${日(表[0].接手时刻)} 以前这个渠道由谁运营的记录` : "这个渠道没有任何运营接手记录");

  const 现 = 表.findLastIndex((r) => 日(r.接手时刻) <= 成);
  if (现 < 0) return 缺段();

  const 已离职 = (r: 任期) => r.离开?.原因 === "离职" && 日(r.离开.时刻) <= 成;
  const 已离开 = (r: 任期) => r.离开 !== null && 日(r.离开.时刻) <= 成;
  /** 到成交那天，这一位在这个渠道上转过正没有 */
  const 转过正 = (i: number): boolean => {
    const r = 表[i];
    const 接 = 日(r.接手时刻);
    const 最早 = 加月(接, 2);
    const 最晚 = 加月(接, 3);
    let 正 = r.转正时刻 === null ? 最晚 : 日(r.转正时刻);
    if (正 < 最早) {
      正 = 最早;
      提示.add("记的转正日早于接手满 2 个月，按满 2 个月那天算");
    } else if (正 > 最晚) {
      正 = 最晚;
      提示.add("记的转正日晚于接手满 3 个月（试用期最长 3 个月），按满 3 个月那天算");
    }
    return 正 <= 成 && (!r.离开 || 正 < 日(r.离开.时刻)) && (i + 1 >= 表.length || 正 < 日(表[i + 1].接手时刻));
  };

  const 现任 = 表[现];
  if (!已离开(现任) && 转过正(现)) return 出(现任.人, "现任运营已转正，这个渠道成交的都归现任");
  if (!已离开(现任) && 线 >= 日(现任.接手时刻)) return 出(现任.人, "线索是现任接手后进来的，归现任");

  // 现任接手前的线索（或现任已经离开、还没人接）：找这条线索原来算谁的；后面有人转过正，就算到那一位名下
  let 主 = 表.findLastIndex((r) => 日(r.接手时刻) <= 线);
  for (let i = Math.max(主, 0); i <= 现; i++) if (转过正(i)) 主 = i;
  if (主 < 0) return 缺段();
  const 原 = 表[主];
  if (已离职(原)) return 出(null, "原来跟这条线索的运营在成交时已离职");
  if (已离开(原) && 线 > 日(原.离开!.时刻)) return 出(null, "线索进来时这个渠道没有人接手");
  return 出(原.人, `线索是原运营 ${原.人} 带来的，人还在职，新接手的还没转正，归原运营`);
}
