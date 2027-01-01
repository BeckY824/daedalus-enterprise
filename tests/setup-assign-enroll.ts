/** 系统分配动作的登记（src/lib/biz-core/assign-enroll.ts）：用例直接引 lib 时页面动作文件没人加载，这里统一登记一次。用到时才按模块路径引，用例打的桩照旧生效 */
import { 固定分配动作 } from "@/lib/biz-core/assign-enroll";

const 线索 = () => import("@/app/(app)/leads/assign-actions");
const 公海 = () => import("@/app/(app)/customers/pool-actions");

固定分配动作({
  超时转出: async (...a) => (await 线索()).超时转出(...a),
  定时分出去: async (...a) => (await 线索()).定时分出去(...a),
  重复咨询转出: async (...a) => (await 线索()).重复咨询转出(...a),
  重复咨询收回后分配: async (...a) => (await 线索()).重复咨询收回后分配(...a),
  重复咨询收回公海: async (...a) => (await 公海()).重复咨询收回公海(...a),
});
