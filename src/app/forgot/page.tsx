import Link from "next/link";
import AuthShell from "../login/AuthShell";
import { 企业版门口 } from "@/lib/enterprise/brand";

/** 必须动态渲染：标题里的产品名取决于运行时的环境变量和授权文件，预渲染会把构建时的值定死 */
export const dynamic = "force-dynamic";

export function generateMetadata() {
  const 门口名 = 企业版门口();
  return 门口名 ? { title: 门口名.名 ?? "找回密码" } : {};
}

export default function ForgotPage() {
  return (
    <AuthShell 门="自部署" 居中 标题="忘了密码" 说明="忘了密码，请系统管理员重置。">
      <p className="auth-alt">
        <Link href="/login">返回登录</Link>
      </p>
    </AuthShell>
  );
}
