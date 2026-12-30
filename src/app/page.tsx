import { redirect } from "next/navigation";
import { currentUser, homeFor } from "@/server/auth";
export default async function Home() {
  const user = await currentUser();
  redirect(user ? (user.mustChangePassword ? "/change-password" : homeFor(user.role)) : "/login");
}
