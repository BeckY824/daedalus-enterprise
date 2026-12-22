import type { 我的用量 } from "@/lib/enterprise/my-ai-usage";

/** 「我的 AI 用量」（T-0765）：只有自己的次数。数由服务端取好传进来，这里不请求 */
export default function MyAiUsage({ 用量 }: { 用量: 我的用量 | "读不出" }) {
  if (用量 === "读不出")
    return (
      <div className="receive-block" data-testid="my-ai-usage" data-set-id="profile.ai_usage">
        <div className="receive-title">我的 AI 用量</div>
        <div className="muted receive-note">暂时读不出来，刷新试试</div>
      </div>
    );
  const 近期用过 = 用量.每天.some((d) => d.次 > 0);
  return (
    <div className="receive-block" data-testid="my-ai-usage" data-set-id="profile.ai_usage">
      <div className="receive-title">我的 AI 用量</div>
      <div className="muted receive-note">{用量.本月 > 0 ? `本月共用了 ${用量.本月} 次` : "本月还没有用过 AI"}</div>
      {用量.功能.map((f) => (
        <div key={f.名} className="my-ai-row" data-testid="my-ai-feature">
          <span>{f.名}</span>
          <span className="my-ai-num">{f.次} 次</span>
        </div>
      ))}
      {近期用过 && (
        <>
          <div className="muted my-ai-sub">最近 14 天每天几次（北京时间）</div>
          <ol className="my-ai-days">
            {用量.每天.map((d, i) => (
              <li key={d.日} className={d.次 ? undefined : "my-ai-zero"} data-testid="my-ai-day">
                <span className="my-ai-date">{i === 用量.每天.length - 1 ? "今天" : d.日.slice(5)}</span>
                <span className="my-ai-num">{d.次}</span>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}
