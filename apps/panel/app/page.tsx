import { redirect } from "next/navigation";

import { getSession } from "@/lib/auth/session";
import { isSetupComplete } from "@/lib/auth/setup";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  if (await getSession()) {
    redirect("/dashboard");
  }

  redirect((await isSetupComplete()) ? "/login" : "/setup");
}
