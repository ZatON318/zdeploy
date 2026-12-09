import { ShieldCheck } from "lucide-react";
import { redirect } from "next/navigation";

import { Brand } from "@/components/brand";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

import { isSetupComplete } from "@/lib/auth/setup";
import { SetupForm } from "./setup-form";

export const dynamic = "force-dynamic";

export const metadata = { title: "Set up" };

export default async function SetupPage() {
  if (await isSetupComplete()) redirect("/login");

  return (
    <div className="space-y-6">
      <div className="flex justify-center">
        <Brand />
      </div>

      <Card>
        <CardHeader className="items-center pt-7 text-center">
          <div className="mb-2 flex size-10 items-center justify-center rounded-full border border-primary/30 bg-primary/10">
            <ShieldCheck className="size-4 text-indigo-300" />
          </div>
          <CardTitle className="text-xl">Set up ZDeploy</CardTitle>
          <CardDescription>
            Create the owner account for this instance. It has full control over projects,
            servers and the edge.
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-4">
          <SetupForm />
        </CardContent>
      </Card>
    </div>
  );
}
