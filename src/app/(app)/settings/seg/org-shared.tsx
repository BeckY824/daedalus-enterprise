"use client";

import { useSettingsNote } from "@/components/settings/InlineNote";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useConsequence } from "@/components/ConsequenceDialog";
import { 部门树 } from "@/lib/project-core/org-tree";
import { 设不设配额 } from "@/actions/lead-assign-actions";
import { 动作出错话 } from "@/lib/stale-deploy";
import type { 组织架构 } from "../OrgTab";

export type 结果 = Promise<{ ok: boolean; error?: string; 提示?: string; 要确认?: string }>;

/** 组织架构各段共用的状态：忙键、跑 / 存、就地提示、后果框、部门树（从原 OrgTab 主函数抽出，行为不变） */
export function useOrgShared(value: 组织架构) {
  const router = useRouter();
  // 就地提示（PR9：不弹顶部 message）
  const [就地, 提示条] = useSettingsNote();
  /*
    忙按项分（原型 st.switch / st.dict「不锁整页」）：一项在存、在等新数据，只灰这一项，别的照常能点。
    键：规则-名、不设配额、字段权限、改权限、部门、市场、副手、无主、成员-id。
    改完到新数据回来之前这一项还算忙：router.refresh 不等它回来就放手，连着拨同一个开关时界面还是旧数据，
    第二下按旧值算、显示和库里对不上（10-25 质量：连关开关要刷新才对）
  */
  const [忙们, set忙们] = useState<ReadonlySet<string>>(() => new Set());
  const [刷新中, 开始刷新_] = useTransition();
  const [等刷新, set等刷新] = useState<ReadonlySet<string>>(() => new Set());
  const 忙 = (键: string) => 忙们.has(键) || (刷新中 && 等刷新.has(键));
  const 刷新 = (键: string) => {
    // 上一次刷新已经回来了：之前等的那些不再算忙，从这一项重新记
    set等刷新((m) => new Set([...(刷新中 ? m : []), 键]));
    开始刷新_(() => router.refresh());
  };
  const 占 = (键: string, 开: boolean) => set忙们((m) => { const n = new Set(m); if (开) n.add(键); else n.delete(键); return n; });
  const { 能改, 是老板, 字段权限挡 } = value;
  const [问后果, 后果框] = useConsequence();
  const 树 = 部门树(value.部门);
  const 名 = new Map(value.部门.map((d) => [d.id, d.name]));
  const 部门选项 = 树.map(({ d, 层 }) => ({ value: d.id, label: `${"　".repeat(层 - 1)}${d.name}` }));
  /** 确认后：服务端回 要确认（改自己会不再是系统管理员，P-判定-06）时先弹二次确认，确认了跑这个 */
  const 跑 = async (键: string, f: () => 结果, 成了?: string, 确认后?: () => 结果): Promise<boolean> => {
    if (忙(键)) return false;
    占(键, true);
    try {
      const r = await f();
      if (!r.ok && r.要确认 && 确认后) {
        // PR9：设管理员类 = 后果框（P-界面-40）
        void 问后果({
          题: "你将不再是系统管理员",
          后果: [{ 标: "收回", 级: "危", 话: r.要确认 }],
          是: "确定改",
          做: async () => {
            const again = await 确认后();
            if (again.ok) 刷新(键);
            return again;
          },
        });
        return false;
      }
      if (!r.ok) 就地.error(r.error ?? "没改成，请稍后再试");
      else {
        if (r.提示) 就地.warning(r.提示);
        else if (成了) 就地.success(成了);
        刷新(键);
      }
      return r.ok;
    } catch (出错) {
      就地.error(动作出错话(出错, "没改成，请稍后再试"));
      return false;
    } finally {
      占(键, false);
    }
  };

  /**
   * 保存键（原型 g.save）：成没成显示在 SaveButton 按钮里（✓ 已保存 / 没保存上 + 原因浮在键上），不写就地小条；
   * 服务端顺带说的提醒（提示）不是成没成，照旧写就地小条
   */
  const 存 = async (键: string, f: () => 结果): Promise<{ ok: boolean; error?: string }> => {
    if (忙(键)) return { ok: false, error: "上一下还在存" };
    占(键, true);
    try {
      const r = await f();
      if (r.ok) {
        if (r.提示) 就地.warning(r.提示);
        刷新(键);
      }
      return r;
    } catch (出错) {
      return { ok: false, error: 动作出错话(出错, "没改成，请稍后再试") };
    } finally {
      占(键, false);
    }
  };
  // 「不设配额」选项：同 拨了，先按拨的显示，页面数据变了听页面的
  const [拨了不设, set拨了不设] = useState<{ 基于: boolean | null | undefined; 开: boolean } | null>(null);
  const 不设配额 = 拨了不设 && 拨了不设.基于 === value.线索不设配额 ? 拨了不设.开 : value.线索不设配额 === true;
  const 拨不设 = async (v: boolean) => {
    if (忙("不设配额")) return;
    set拨了不设({ 基于: value.线索不设配额, 开: v });
    const ok = await 跑("不设配额", () => 设不设配额(v), v ? "已改成不设配额：人人参与自动分配、不限额" : "已改回按配额分配");
    if (!ok) set拨了不设(null);
  };
  const 人选项 = value.成员.map((m) => ({ value: m.id, label: m.name }));
  const 只看 = !能改 && <span style={{ color: "var(--text-muted)" }}>{value.不管设置 ? "你被设为「不管设置」，这里只能看" : "只有总管理能改"}</span>;
  return { value, 能改, 是老板, 字段权限挡, 忙, 占, 刷新, 跑, 存, 就地, 提示条, 问后果, 后果框, 树, 名, 部门选项, 不设配额, 拨不设, 人选项, 只看 };
}

export type OrgCtx = ReturnType<typeof useOrgShared>;
