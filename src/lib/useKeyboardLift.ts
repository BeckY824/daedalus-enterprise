"use client";
import { useEffect } from "react";

/**
 * 手机（< 768 宽）软键盘弹出时，把键盘占掉的高度写到 <html> 的 --kb-lift，
 * 右下角的 AI 浮标（.ai-fab）、画像建议卡（.profile-suggest-float）据此上移让开。
 * 靠 visualViewport 的高度差；没有 visualViewport、或宽度 ≥ 768（桌面）就不动（--kb-lift 不存在 = 0）。
 */
export function useKeyboardLift() {
  useEffect(() => {
    const vv = window.visualViewport;
    const root = document.documentElement;
    if (!vv) return;
    const 量 = () => {
      if (window.innerWidth >= 768) return void root.style.removeProperty("--kb-lift");
      // 双指放大时 visualViewport 也会变矮，不是键盘：放大了（scale > 1.01）就不抬
      if (vv.scale > 1.01) return void root.style.removeProperty("--kb-lift");
      const 差 = Math.round(window.innerHeight - vv.height - vv.offsetTop);
      if (差 > 80) root.style.setProperty("--kb-lift", `${差}px`);
      else root.style.removeProperty("--kb-lift");
    };
    量();
    vv.addEventListener("resize", 量);
    vv.addEventListener("scroll", 量);
    window.addEventListener("resize", 量);
    return () => {
      vv.removeEventListener("resize", 量);
      vv.removeEventListener("scroll", 量);
      window.removeEventListener("resize", 量);
      root.style.removeProperty("--kb-lift");
    };
  }, []);
}
