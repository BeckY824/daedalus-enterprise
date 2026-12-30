"use client";

import { useId, type ReactNode } from "react";
import EmptyState from "@/components/EmptyState";
import Section from "@/components/kit/Section";
import { InfoTip } from "@/components/SchemeC";
import { 转化率字, type 漏斗格 } from "@/packs/board/ui/overview/funnel";

/**
 * 复盘页的全周期项目漏斗（定稿 #15）：四段横向流动，段的宽窄 = 这一段占第一段的比例。
 * 个数写在段上面、转化率（相对上一段）写在下面；含义靠字，颜色只是同一种蓝由浅到深。窄屏改成上下排的横条。
 * 纯展示，数在 funnel.ts 算好、随复盘页一次取回来。
 * 矮（P15）：和右边的线索瀑布并排摆，两块等高、不套框（UI-1226）；说明进标题旁的 ⓘ。
 */
/** 一段的轮廓（0–100 的画布）：左边高 a，后半段收到下一段的高 n，上下对称；左圆 / 右圆 = 这一头是断开的，收成圆角 */
function 段形(a: number, n: number, 左圆: boolean, 右圆: boolean) {
  const [上, 下] = [(100 - a) / 2, (100 - n) / 2];
  const [左, 右] = [左圆 ? Math.min(6, a / 2) : 0, 右圆 ? Math.min(6, n / 2) : 0]; // 画布被横向拉宽，横向半径按 5 走
  const [左横, 右横] = [左 ? 5 : 0, 右 ? 5 : 0];
  return `M0 ${上 + 左}Q0 ${上} ${左横} ${上}H45C75 ${上} 75 ${下} ${100 - 右横} ${下}Q100 ${下} 100 ${下 + 右}V${100 - 下 - 右}Q100 ${100 - 下} ${100 - 右横} ${100 - 下}C75 ${100 - 下} 75 ${100 - 上} 45 ${100 - 上}H${左横}Q0 ${100 - 上} 0 ${100 - 上 - 左}Z`;
}

export default function ProjectFunnel({ 漏斗, 说明, 空, 矮 = false, 脚 }: {
  漏斗: 漏斗格[]; 说明: string; 空: { title: string; hint: string }; 矮?: boolean;
  /** 卡底一行（「已经结束的：…」并进漏斗卡，R-新13） */
  脚?: ReactNode;
}) {
  const 头 = 漏斗[0]?.count ?? 0;
  const 号 = useId();
  /** 这一段占第一段的百分比；有数就留一点，看得见 */
  const 占 = (n: number) => (n > 0 ? Math.max((n / 头) * 100, 5) : 0);
  return (
    <div className={["rv-blk", 矮 ? "pfun-card" : "", "pfun-now"].filter(Boolean).join(" ")}>
    <Section 标题={<>全周期漏斗 <InfoTip text={说明} label="全周期漏斗说明" /></>}>
      {头 > 0 ? (
        <ol className={`pfun${矮 ? " pfun-low" : ""}`} aria-label="项目漏斗：线索、商机、订单、交付">
          {漏斗.map((g, i) => {
            const 前 = i > 0 ? 漏斗[i - 1].段 : null;
            const 率 = 转化率字(g.转化率);
            return (
              <li
                key={g.段}
                className="pfun-row"
                aria-label={`${g.段} ${g.count} 个${前 ? `，${前}到${g.段}转化 ${率 === "—" ? "无" : 率}` : ""}`}
              >
                <span className="pfun-name" aria-hidden="true">{g.段}</span>
                <b className="pfun-n" aria-hidden="true">{g.count.toLocaleString("zh-CN")}</b>
                <svg className="pfun-flow" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                  <linearGradient id={`${号}${i}`}>
                    <stop offset="0" className={`pfun-s${i + 1}`} />
                    <stop offset="1" className={`pfun-s${Math.min(i + 2, 4)}`} />
                  </linearGradient>
                  {g.count > 0 && <path d={段形(占(g.count), i < 漏斗.length - 1 ? 占(漏斗[i + 1].count) : 占(g.count), i === 0 || 漏斗[i - 1].count === 0, i === 漏斗.length - 1)} fill={`url(#${号}${i})`} />}
                </svg>
                <svg className="pfun-track" aria-hidden="true">
                  {g.count > 0 && <rect className={`pfun-bar pfun-c${i + 1}`} width={`${占(g.count)}%`} height="100%" rx="4" />}
                </svg>
                <span className="pfun-rate" aria-hidden="true">
                  {前 ? (
                    <>
                      <span className="pfun-rate-v">{率}</span>
                      <span className="pfun-rate-k">较{前}</span>
                    </>
                  ) : (
                    <span className="pfun-rate-k">起点</span>
                  )}
                </span>
              </li>
            );
          })}
        </ol>
      ) : (
        <EmptyState title={空.title} hint={空.hint} demo={false} />
      )}
      {脚 && <p className="pfun-foot">{脚}</p>}
    </Section>
    </div>
  );
}
