import { pluginTransport } from "@/src/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function GET() { return pluginTransport.list(); }
// Acumen: no POST refresh. It only rescanned community packages, which are not loaded.
