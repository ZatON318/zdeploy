import { ArrowRight, LockKeyhole } from "lucide-react";
import { redirect } from "next/navigation";

import { Brand } from "@/components/brand";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

import { getSession } from "@/lib/auth/session";
import { isSetupComplete } from "@/lib/auth/setup";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";

export const metadata = { title: "Sign in" };

export default async function LoginPage() {
  if (await getSession()) redirect("/dashboard");
  if (!(await isSetupComplete())) redirect("/setup");

  return (
    <div className="space-y-6">
      <div className="flex justify-center">
        <Brand />
      </div>

      <Card>
        <CardHeader className="items-center pt-7 text-center">
          <div className="mb-2 flex size-10 items-center justify-center rounded-full border border-primary/30 bg-primary/10">
            <LockKeyhole className="size-4 text-indigo-300" />
          </div>
          <CardTitle className="text-xl">Welcome back</CardTitle>
          <CardDescription>Sign in to manage your fleet.</CardDescription>
        </CardHeader>
        <CardContent className="pt-4">
          <LoginForm />
        </CardContent>
      </Card>

      <p className="flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
        Self-hosted. Your infrastructure, your rules.
        <ArrowRight className="size-3" />
      </p>
    </div>
  );
}
