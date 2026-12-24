import { connection, NextResponse } from "next/server";
import { WIDGET_CATALOG } from "@/lib/catalog/components";
import { resolveServerArkConfig } from "@/lib/pipeline/orchestrator";

export async function GET() {
  await connection();
  const config = resolveServerArkConfig();

  return NextResponse.json(
    {
      ...config,
      catalog: WIDGET_CATALOG,
    },
    {
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}
