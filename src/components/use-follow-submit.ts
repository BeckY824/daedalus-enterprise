"use client";

/**
 * T-1218 记沟通断网再点不重复（表单这一头）。
 * 提交号 = 基号-内容指纹：基号每记成一条换一个、随草稿存取；指纹只算人填的，改了内容就是新的一条。
 * 欠着 = 沟通已记下、后面的待办 / 计划请求没回来：再点只补这几样，不再记沟通。
 */
import { useRef, useState } from "react";

export type 后步 = { 类: string; 做: () => Promise<{ ok: boolean }> };

const 不算 = ["卡号", "id", "版本", "sourceText", "附带", "附件摘要", "确认过期待办", "阶段", "录音id"];
const 指纹 = (v: unknown) => {
  const s = JSON.stringify(v, (k, x) => (不算.includes(k) ? undefined : k === "occurredAt" ? String(x).slice(0, 16) : x));
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
};
const 新基号 = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

export function useFollowSubmit() {
  const 基 = useRef<string | null>(null);
  const 欠 = useRef<{ 步们: 后步[]; 拒了: string[]; 完: (没成: string[]) => void } | null>(null);
  const [欠着, set欠着] = useState(false);
  const 取基号 = () => (基.current ??= 新基号());
  const 号 = (内容: unknown) => `${取基号()}-${指纹(内容)}`;

  /** 服务端明说不行的不重试（记进「没存上」）；请求抛错（断网）的留着下次补 */
  async function 跑() {
    const 这 = 欠.current!;
    const 剩: 后步[] = [];
    for (const 步 of 这.步们) {
      try {
        if (!(await 步.做()).ok) 这.拒了.push(步.类);
      } catch {
        剩.push(步);
      }
    }
    if (欠.current !== 这) return { ok: false as const, error: "" }; // 补到一半框关了：已按已记下收过尾
    这.步们 = 剩;
    set欠着(剩.length > 0);
    if (剩.length) {
      const 哪些 = [...new Set(剩.map((x) => x.类))].join("、");
      return { ok: false as const, error: `沟通已记下，${哪些}没存上，再点一次只补${哪些}` };
    }
    欠.current = null;
    这.完(这.拒了);
    return { ok: true as const };
  }

  return {
    欠着,
    取基号,
    带回: (v: unknown) => { if (typeof v === "string") 基.current = v; },
    换: () => { 基.current = null; },
    号,
    /** 给写入参数带上提交号；附 = 不在参数里、但也是人填的那几样（附件、卡点……） */
    带号: <T extends object>(参: T, 附: unknown): T & { 提交号?: string } => ("id" in 参 && 参.id ? 参 : { ...参, 提交号: 号([参, 附]) }),
    做后步: (步们: 后步[], 完: (没成: string[]) => void) => { 欠.current = { 步们, 拒了: [], 完 }; return 跑(); },
    /** 有欠着的就补；没有回 null */
    补: () => (欠.current ? 跑() : null),
    /** 关框：欠着的按已记下收尾 */
    弃: () => {
      const 这 = 欠.current;
      欠.current = null;
      set欠着(false);
      这?.完([...这.拒了, ...这.步们.map((x) => x.类)]);
    },
  };
}
