/** Next.js boot hook: verify the pinned security root and install DB guards. */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  try {
    const { runBootChecks } = await import("./instrumentation-node");
    await runBootChecks();
  } catch (error) {
    console.error("[commander] boot checks failed", error);
  }
}
