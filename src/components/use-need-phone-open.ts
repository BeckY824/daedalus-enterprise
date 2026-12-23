import { useEffect } from "react";

/** 「去补手机号」带 ?补手机号=1 进客户页：首屏画完就开联系人编辑，参数用完去掉（刷新不再弹） */
export function useNeedPhoneOpen(开: () => void) {
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("补手机号") !== "1") return;
    const t = window.setTimeout(() => {
      q.delete("补手机号");
      window.history.replaceState(window.history.state, "", `${window.location.pathname}${q.size ? `?${q}` : ""}${window.location.hash}`);
      开();
    }, 0);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在进页面时看一次
  }, []);
}
