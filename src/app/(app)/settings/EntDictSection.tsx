"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useSettingsNote } from "@/components/settings/InlineNote";
import { 动作出错话 } from "@/lib/stale-deploy";
import type { 分配谁能用配置 } from "@/lib/biz-core/assign-use";
import type { 字典项, 存结果, 结果, 卡忙 } from "@/components/settings/project-shared";
import EntDictCard from "./seg/EntDictSeg";
import AssignTable from "./seg/AssignTable";

export type 企业选项块 = {
  /** 按种类分的字典项 */
  各类: Record<string, 字典项[]>;
  /** 分配方式每一项谁能用（存过的；没存的项按默认） */
  谁能用配置: 分配谁能用配置;
  /** 这个人能不能改：null = 能改，否则是「只有……能改」那句（按「后台设置谁能改」的字典那一行，和服务端同一套） */
  挡: string | null;
};

/**
 * 「业务配置」栏里的「字段选项」一块（E-1026）：企业版选项字典（客户类型、客户属性排最前，其余分配方式、回收原因……），
 * 原来在「项目模式」栏，项目模式开关关着时看不到。谁能改仍按 挡（后台设置谁能改 · 字典那一行），按身份看不到的照旧看不到。
 * 忙按卡分（同原来 ProjectSettingsTab 的写法）：一张卡在存只灰这张卡
 */
/** 改选项、存谁能用的公共一套：忙按卡分，成没成就地提示 */
function useCardBusy() {
  const router = useRouter();
  const [就地, 提示条] = useSettingsNote();
  const [忙们, set忙们] = useState<Readonly<Record<string, number>>>({});
  const 记忙 = (键: string, d: 1 | -1) => set忙们((m) => ({ ...m, [键]: Math.max(0, (m[键] ?? 0) + d) }));
  const 跑 = async (键: string, f: () => 结果, 成了?: string) => {
    记忙(键, 1);
    try {
      const r = await f();
      if (!r.ok) 就地.error(r.error ?? "没改成，请稍后再试");
      else {
        if (成了) 就地.success(成了);
        router.refresh();
      }
      return r.ok;
    } catch (出错) {
      就地.error(动作出错话(出错, "没改成，请稍后再试"));
      return false;
    } finally {
      记忙(键, -1);
    }
  };
  const 存 = async <T extends 存结果>(键: string, f: () => 结果<T>, 成了?: string | ((r: T) => string | undefined)): Promise<T | { ok: false; error: string }> => {
    记忙(键, 1);
    try {
      const r = await f();
      if (r.ok) {
        const 话 = typeof 成了 === "function" ? 成了(r) : 成了;
        if (话) 就地.success(话);
        router.refresh();
      }
      return r;
    } catch (出错) {
      return { ok: false, error: 动作出错话(出错, "没改成，请稍后再试") };
    } finally {
      记忙(键, -1);
    }
  };
  const 卡 = (键: string): 卡忙 => ({ 忙: (忙们[键] ?? 0) > 0, 跑: (f, 成了) => 跑(键, f, 成了), 存: (f, 成了) => 存(键, f, 成了) });

  return { 卡, 提示条 };
}

/** 线索分配第③步里的那张表（U365）：和下拉选项同一份数据、同一批保存动作 */
export function AssignUseSection({ value }: { value: 企业选项块 }) {
  const { 卡, 提示条 } = useCardBusy();
  return (
    <>
      <AssignTable 项们={value.各类.assign ?? []} 配置={value.谁能用配置} 挡={value.挡} 卡={卡} />
      {提示条}
    </>
  );
}

/** 分配在别处 = 分配方式已经摆在「线索分配」里，这里不再摆一份 */
export default function EntDictSection({ value, 分配在别处 }: { value: 企业选项块; 分配在别处?: boolean }) {
  const { 卡, 提示条 } = useCardBusy();
  return (
    <div className="ent-dict-sec" data-testid="ent-dict-section">
      <div className="ent-dict-sec-head">字段选项</div>
      <div className="ent-dict-sec-note">客户类型、客户属性、回收原因等下拉里的选项，在这里加、改名、停用。</div>
      <EntDictCard 各类={value.各类} 谁能用配置={value.谁能用配置} 挡={value.挡} 卡={卡} 分配在别处={分配在别处} />
      {提示条}
    </div>
  );
}
