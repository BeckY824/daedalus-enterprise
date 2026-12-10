"use client";

/**
 * 设置 → 业务配置 →「能力评估权重」（企业版，P2 6.1）：五项能力各占多少。业务那边维度名和权重还没定，先按五项各 20% 跑；
 * 系统管理员能改，别人只读；加起来必须正好 100 才能保存，改完每一版都留痕。打开时自己取一遍，页签不用多传。
 */
import { useEffect, useState } from "react";
import { Button, Card, InputNumber } from "antd";
import SaveButton from "@/components/SaveButton";
import { 动作出错话 } from "@/lib/stale-deploy";
import type { 能力权重概况 } from "@/lib/enterprise/ability-config";
import { 读能力权重, 设能力权重 } from "./ability-actions";

const 好 = (x: unknown): 能力权重概况 | null => {
  const o = x as 能力权重概况 | null;
  return o && typeof o === "object" && Array.isArray(o.维度) && o.当前 && Array.isArray(o.当前.权重) ? o : null;
};

export default function AbilityWeightsCard() {
  const [概况, set概况] = useState<能力权重概况 | null>(null);
  const [草稿, set草稿] = useState<(number | null)[] | null>(null);

  useEffect(() => {
    let 还在 = true;
    void 读能力权重().then((x) => 还在 && set概况(好(x)), () => {});
    return () => {
      还在 = false;
    };
  }, []);

  if (!概况) return null;
  const 值 = 草稿 ?? 概况.当前.权重;
  const 总和 = 值.reduce<number>((a, n) => a + (n ?? 0), 0);
  const 整 = 值.every((n) => typeof n === "number" && Number.isInteger(n) && n >= 0);
  const 合格 = 整 && 总和 === 100;
  const 合计话 = `改后合计 ${整 ? `${总和}%` : "—"}${合格 ? "" : `，要正好 100%${整 ? `（${总和 < 100 ? "还差" : "多了"} ${Math.abs(100 - 总和)}）` : "，每项填 0 以上的整数"}`}`;
  const 版本话 = 概况.当前.版本 === 0 ? "当前：默认各 20%（还没改过）" : `当前第 ${概况.当前.版本} 版`;
  const 改了 = 草稿 != null && 草稿.some((n, i) => n !== 概况.当前.权重[i]);

  async function 存(): Promise<{ ok: boolean; error?: string }> {
    try {
      const r = await 设能力权重(值 as number[]);
      if (!r.ok) return r;
      set概况(好(r.概况));
      set草稿(null);
      return { ok: true };
    } catch (出错) {
      return { ok: false, error: 动作出错话(出错, "没改成，请稍后再试") };
    }
  }

  return (
    <Card
      title="能力评估权重"
      data-testid="ability-weights"
      data-set-find="能力评估 权重 五项能力"
      extra={!概况.能改 && (() => {
        const 话 = 概况.只读原因 === "视图" ? "切换视图中不能改" : "只有系统管理员能改";
        return <span className="muted abw-extra" title={话}>{话}</span>;
      })()}
    >
      <p className="muted abw-note">
        五项能力评估各占多少，业务那边还没定，先按每项 20% 用；五项名字也是暂用的。定下来以后在这里改，改了以后评估按新的算，每次改动都留痕。
      </p>
      <ul className="abw-list" data-testid="ability-weights-list">
        {概况.维度.map((名, i) => (
          <li key={名} className="abw-row">
            <span className="abw-name" title={`${名}（暂用名，待业务给名）`}>{名}<span className="muted">（暂用名）</span></span>
            <InputNumber data-set-id="business.ability_weights"
              aria-label={`${名}权重`}
              className="abw-input"
              min={0}
              max={100}
              step={1}
              precision={0}
              value={值[i] ?? null}
              disabled={!概况.能改}
              onChange={(v) => set草稿(值.map((n, j) => (j === i ? (typeof v === "number" ? v : null) : n)))}
              addonAfter="%"
            />
          </li>
        ))}
      </ul>
      <div className={合格 ? "abw-sum" : "abw-sum abw-bad"} data-testid="ability-weights-sum" role="status" title={合计话}>
        {合计话}
      </div>
      {概况.能改 && (
        <div className="abw-save">
          <SaveButton disabled={!改了 || !合格} data-testid="ability-weights-save" 做={存}>保存</SaveButton>
          <Button data-set-id="business.act.abilityweightscard1" disabled={!改了} onClick={() => set草稿(null)}>放弃修改</Button>
        </div>
      )}
      <div className="muted abw-ver" data-testid="ability-weights-ver" title={版本话}>{版本话}</div>
    </Card>
  );
}
