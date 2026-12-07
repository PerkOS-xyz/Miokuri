import { snapshot } from "@/lib/desk";
import { handle } from "@/lib/http";

export const GET = () => handle(snapshot);
