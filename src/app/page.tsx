import { redirect } from "next/navigation";
import { getCtx } from "@/lib/context";

export default async function Home() {
  redirect((await getCtx()) ? "/attention" : "/welcome");
}
