import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth-forms";
import { currentUser } from "@/server/auth";
export const metadata: Metadata = { title: "ورود" };
export default async function LoginPage() { if (await currentUser()) redirect("/"); return <LoginForm />; }
