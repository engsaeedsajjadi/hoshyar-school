import { after } from "next/server";
import { api } from "@/server/http";
import { processSource } from "@/server/services/sources";

export const maxDuration = 300;
export const POST = api({ permission: "curriculum.manage", limit: { name: "process", max: 20, windowSec: 300 } }, async ({ params }) => { after(() => processSource(params.id)); });
