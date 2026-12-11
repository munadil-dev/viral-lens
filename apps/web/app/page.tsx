import { redirect } from "next/navigation";

import { DocumentsSidebar } from "@/components/documents-sidebar";
import { LogoutButton } from "@/components/logout-button";
import { getCurrentUser } from "@/lib/session";

export default async function Home() {
  const user = await getCurrentUser();

  if (!user) redirect("/login");

  return (
    <div className="flex h-screen flex-col">
      <header className="flex items-center justify-between border-b px-4 py-3">
        <h1 className="text-lg font-semibold">ViralLens</h1>

        <div className="flex items-center gap-4">
          <span className="text-sm text-muted-foreground">{user.email}</span>
          <LogoutButton />
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-[20rem_1fr]">
        <DocumentsSidebar />

        <main className="flex items-center justify-center p-6 text-sm text-muted-foreground">
          Upload documents on the left. Chat comes next.
        </main>
      </div>
    </div>
  );
}
