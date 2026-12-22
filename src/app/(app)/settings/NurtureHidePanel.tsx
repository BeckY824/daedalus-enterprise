"use client";
/**
 * 项目模式 → 阶段规则里「隐藏潜客培育」开着时的挪动清单（M-节点-12 ③，Even E-789 四：要开之前先发清单，确认后才一次性挪）。
 * 只有总管理看得到、点得了（服务端 读挪动清单 / 确认挪动潜客培育 都认「能改后台设置」，别人读回错误这块就不出）。
 * 清单：将挪动 N 个项目、转为普通跟进计划 M 条；项目号 + 负责人（负责人 id 换成姓名显示，名单拿不到就留 id）。
 * 确认挪动把看到的个数和指纹一起交回，清单之后变了服务端一个都不挪。
 */
import { useCallback, useEffect, useState } from "react";
import { Button, Tooltip } from "antd";
import InlineConfirm from "@/components/InlineConfirm";
import { 读挪动清单, 确认挪动潜客培育 } from "./nurture-hide-actions";
import type { 挪动清单 } from "@/lib/project/nurture-hide-move";
import { WhyOff } from "@/components/SchemeC";

const 最多列 = 20;

export default function NurtureHidePanel() {
  const [清单, set清单] = useState<挪动清单 | null>(null);
  const [出不来, set出不来] = useState(false);
  const [姓名们, set姓名们] = useState<Record<string, string>>({});
  const [话, set话] = useState<string | null>(null);

  const 读 = useCallback(async () => {
    const r = await 读挪动清单();
    if (!r.ok) { set出不来(true); return; }
    // 开关关着这块不出（外层按开关判，这里再兜一道：读回开着才显示）
    set出不来(!r.开着);
    set清单(r.清单);
    set姓名们(r.姓名们);
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- 进页拉一次服务端清单，读回后才有东西可显示
  useEffect(() => { void 读(); }, [读]);

  if (出不来 || !清单) return null;
  const 空 = 清单.个数 === 0;
  return (
    <div className="org-rule org-rule-gap nurture-hide-panel" data-testid="nurture-hide-panel">
      <span className="org-rule-name">隐藏潜客培育：挪动清单</span>
      <p className="muted org-rule-say" data-testid="nurture-hide-summary">
        {空 ? "没有停在潜客培育的在推项目，不用挪。" : `将挪动 ${清单.个数} 个项目到线索验证、转为普通跟进计划 ${清单.转普通计划数} 条。确认前什么都不会动；挪走的不会回挪。`}
      </p>
      {!空 && (
        <ul className="muted nurture-hide-list">
          {清单.项目们.slice(0, 最多列).map((p) => (
            <Tooltip key={p.项目号} title={`${p.项目号} · ${姓名们[p.负责人] ?? p.负责人}`}>
              <li className="nurture-hide-item">{p.项目号} · {姓名们[p.负责人] ?? (p.负责人 || "—")}</li>
            </Tooltip>
          ))}
          {清单.项目们.length > 最多列 && <li>…另有 {清单.项目们.length - 最多列} 个</li>}
        </ul>
      )}
      <InlineConfirm
        问={空 ? "没有要挪的项目" : `挪动 ${清单.个数} 个项目？挪走不回挪`}
        是="确认挪动"
        中性
        做={async () => {
          const r = await 确认挪动潜客培育(清单.个数, 清单.指纹);
          if (!r.ok) { set话(r.error); await 读(); return { ok: false as const, error: r.error }; }
          set话(`已挪动 ${r.挪了} 个项目，${r.转了计划} 条培育计划转为普通跟进计划`);
          await 读();
          return { ok: true as const };
        }}
      >
        <WhyOff why={空 && "没有要挪的项目"}><Button size="small" disabled={空} data-testid="nurture-hide-confirm">确认挪动</Button></WhyOff>
      </InlineConfirm>
      {话 && <p className="muted nurture-hide-msg" data-testid="nurture-hide-msg">{话}</p>}
    </div>
  );
}
