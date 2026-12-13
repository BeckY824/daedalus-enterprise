/**
 * 同一条录音只许一个窗口在录（F-071 补）：录的窗口在录音编号到手后占一把 Web Lock（名字带编号），跟着这一次录音走：收尾（传完、保存 / 丢掉回来）真正结束才放，面板先关了、锁后到手的到手即放；草稿条「接着传」期间也占同一把；
 * 另一个标签页点「接着传 / 保存已传的」前先问一下这把锁在不在，在就写「这条正在录或正在传（可能在另一个窗口），等它完了再点」，不去动它的片。
 * 浏览器没有 navigator.locks（旧浏览器）= 认不出，照旧放行（不做 BroadcastChannel 兜底）。
 */
type 锁管 = { request: (name: string, opt: { ifAvailable?: boolean }, cb: (l: unknown) => unknown) => Promise<unknown> };
const 管 = (): 锁管 | null => (typeof navigator !== "undefined" && (navigator as unknown as { locks?: 锁管 }).locks) || null;
const 锁名 = (录音: string) => `crec-rec:${录音}`;

/** 占住这条录音：回「放」；认不出（没有 Web Locks）回空操作。占锁等不到（别的窗口占着）也回空操作，不挡录音 */
export async function 占录音锁(录音: string, 锁: 锁管 | null = 管()): Promise<() => void> {
  if (!锁) return () => {};
  let 放: () => void = () => {};
  const 占到 = new Promise<boolean>((ok) => {
    void 锁.request(锁名(录音), { ifAvailable: true }, (l: unknown) => {
      if (!l) { ok(false); return undefined; }
      ok(true);
      return new Promise<void>((done) => { 放 = done; });
    }).catch(() => ok(false));
  });
  await 占到;
  return () => 放();
}

/** 另一个窗口（或本页的录音面板）正在录这条吗：认不出 = false */
export async function 别窗在录(录音: string, 锁: 锁管 | null = 管()): Promise<boolean> {
  if (!锁) return false;
  try {
    return (await 锁.request(锁名(录音), { ifAvailable: true }, (l: unknown) => !l)) === true;
  } catch {
    return false;
  }
}
