/** 超时回收的登记（线上由 instrumentation-node 开机引入 lib/flows/timeout-reclaim）：用例直接列公海时没人加载它，这里统一登记一次。用到时才引，用例打的桩照旧生效 */
import { 登记超时收回 } from "@/lib/project-core/timeout-sweep-port";

登记超时收回(async (me) => (await import("@/lib/flows/timeout-reclaim")).公海超时收回(me));
