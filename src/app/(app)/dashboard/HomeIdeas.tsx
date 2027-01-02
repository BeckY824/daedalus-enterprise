"use client";
/**
 * 首页那句话末尾的「N 个新想法」（T-1691）：没有就什么都不画，不标红、不算进待办数。点开是抽屉，每条写清依据。
 * 打开过就算看过（当周不再出），所以关上抽屉后这一截跟着没了；这一次打开的还看得全。
 */
import { useEffect, useState } from "react";
import { Button, Switch } from "antd";
import SideDrawer from "@/components/kit/SideDrawer";
import { useViewAs } from "@/components/ViewAsContext";
import { 记想法看过, 开关想法类 } from "@/actions/pref-actions";
import type { 想法, 想法类 } from "@/lib/project-core/ideas-rules";

const 类说明: Record<想法类, string> = { 见面: "见面前看一眼", 报价: "报价怎么调", 换思路: "换个思路跟" };
type 回 = { 开着: boolean; 想法: 想法[]; 关: 想法类[] };

async function 取(地址: string): Promise<回 | null> {
  try {
    const r = await fetch(地址);
    return r.ok ? ((await r.json()) as 回) : null;
  } catch {
    return null;
  }
}

/** 三类各一个开关：抽屉底下和「设置 → 个人资料」共用。不给初值就自己取，没开这功能的部署不画 */
export function IdeaKinds({ 初值 }: { 初值?: 想法类[] }) {
  const [关, set关] = useState<想法类[] | null>(初值 ?? null);
  const [错, set错] = useState("");
  useEffect(() => {
    if (初值) return;
    let 在 = true;
    void 取("/api/home-ideas?kinds=1").then((r) => { if (在 && r?.开着) set关(r.关); });
    return () => { 在 = false; };
  }, [初值]);
  if (!关) return null;
  return (
    <section className="home-idea-kinds" data-testid="idea-kinds">
      <h3 className="home-idea-h">首页给我想法</h3>
      {(Object.keys(类说明) as 想法类[]).map((k) => (
        <label key={k} className="home-idea-kind">
          <span>{类说明[k]}</span>
          <Switch
            size="small"
            aria-label={类说明[k]}
            checked={!关.includes(k)}
            onChange={async (开) => {
              const 旧 = 关;
              set错("");
              set关(开 ? 旧.filter((x) => x !== k) : [...旧, k]);
              const r = await 开关想法类(k, 开).catch(() => ({ ok: false as const, error: "没存上，请再点一次" }));
              if (!r.ok) { set关(旧); set错(r.error); }
            }}
          />
        </label>
      ))}
      {错 && <p className="muted" role="alert">{错}</p>}
    </section>
  );
}

export default function HomeIdeas() {
  const 视图中 = useViewAs();
  const [回, set回] = useState<回 | null>(null);
  const [开, set开] = useState(false);
  useEffect(() => {
    if (视图中) return;
    let 在 = true;
    void 取("/api/home-ideas").then((r) => { if (在) set回(r); });
    return () => { 在 = false; };
  }, [视图中]);
  const 们 = 回?.想法 ?? [];
  if (视图中 || !回 || !们.length) return null;
  const 收 = () => { set开(false); };
  return (
    <>
      <button
        type="button"
        className="home-today-go"
        data-testid="home-ideas"
        aria-haspopup="dialog"
        onClick={() => {
          set开(true);
          void 记想法看过(们.map((x) => x.键)).catch(() => null);
        }}
      >
        <b>{们.length} 个新想法</b>
      </button>
      <SideDrawer title="新想法" open={开} onClose={收} afterOpenChange={(o) => { if (!o) set回(null); }} footer={<Button onClick={收}>知道了</Button>}>
        <ul className="home-idea-l">
          {们.map((x) => (
            <li key={x.键} className="home-idea" data-testid="home-idea">
              <b>{x.标题}</b>
              <p>{x.依据}</p>
              {x.打法 && <p className="muted">{x.打法}</p>}
            </li>
          ))}
        </ul>
        <IdeaKinds 初值={回.关} />
      </SideDrawer>
    </>
  );
}
