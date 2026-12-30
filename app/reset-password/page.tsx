import { AuthForm } from "@/components/auth-form";

type ResetPageProps = { searchParams: Promise<{ token?: string | string[]; oobCode?: string | string[] }> };
export const metadata = { title: "Choose a new password", robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function ResetPasswordPage({ searchParams }: ResetPageProps) {
  const params = await searchParams;
  const value = params.oobCode || params.token;
  const token = Array.isArray(value) ? value[0] : value;
  return <AuthForm mode="reset" token={token} />;
}
