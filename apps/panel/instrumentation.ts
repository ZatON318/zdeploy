export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const { ensureLocalAgent } = await import("./lib/local-agent");

  try {
    await ensureLocalAgent();
  } catch (error) {
    console.error("[panel] local agent bootstrap failed:", error);
  }
}
