/**
 * 企业版导入 · 规整：客户因为撞了已有客户（在用的、或回收站里的）整条没导，下面的联系人、沟通说清是跟着它没导，
 * 不写「找不到所属客户」（T-1600）。先按 ID 认，再按名称认；挂得上我们这边客户的轮不到这里
 */
export class 撞号没导的客户 {
  private 按ID = new Map<string, { 名: string; 话: string }>();
  private 按名 = new Map<string, { 名: string; 话: string }>();

  记(外部ID: string, 名: string, 名键: string, 在回收站 = false): void {
    const 条 = { 名: 名 || 外部ID, 话: 在回收站 ? "撞了回收站里的客户" : "撞了已有客户" };
    this.按ID.set(外部ID, 条);
    if (名) this.按名.set(名键, 条);
  }

  /** 所属客户是撞号没导的 → 子行的原因；不是 → null */
  子行原因(ref: string | null | undefined, 名: string | null | undefined, 名键: string): string | null {
    const 条 = (ref && this.按ID.get(ref)) || (名 && this.按名.get(名键)) || null;
    return 条 ? `所属客户「${名 || 条.名}」${条.话}没导，所以这一条也不导` : null;
  }
}
