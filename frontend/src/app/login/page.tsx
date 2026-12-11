"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2 } from "lucide-react";
import { apiFetch } from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);
    const form = new FormData(event.currentTarget);
    const identifier = String(form.get("identifier") ?? "").trim();
    const credentials = identifier.includes("@") ? { email: identifier } : { phone: identifier };
    try {
      const response = await apiFetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...credentials, password: form.get("password") }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error ?? "Unable to sign in.");
        return;
      }
      localStorage.setItem("estatezen_token", result.data.accessToken);
      localStorage.setItem("estatezen_user", JSON.stringify(result.data.user));
      router.push("/dashboard");
    } catch {
      setError("Could not reach the service. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-[#f3efe6] px-5">
      <form onSubmit={submit} className="w-full max-w-md rounded-sm bg-white p-8 card-shadow">
        <Link href="/" className="flex items-center gap-2">
          <span className="grid h-10 w-10 place-items-center border border-[#b8a16a] text-[#9d8954]"><Building2/></span>
          <span className="text-xl font-bold tracking-[.08em]">ESTATEHUB ELITE</span>
        </Link>
        <h1 className="mt-8 text-3xl font-bold">Welcome back</h1>
        <p className="mt-2 text-slate-500">Sign in to manage your properties and enquiries.</p>
        {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        <label className="mt-6 block text-sm font-bold">Email or phone
          <input name="identifier" autoComplete="username" required className="mt-2 h-12 w-full rounded-lg border px-4"/>
        </label>
        <label className="mt-4 block text-sm font-bold">Password
          <input name="password" type="password" autoComplete="current-password" required className="mt-2 h-12 w-full rounded-lg border px-4"/>
        </label>
        <div className="mt-3 text-right text-sm"><Link href="/forgot-password" className="font-semibold text-[#9d8954]">Forgot password?</Link></div>
        <button disabled={loading} className="mt-5 h-12 w-full rounded-sm bg-[#171815] font-bold uppercase tracking-widest text-white disabled:opacity-60">
          {loading ? "Signing in..." : "Login"}
        </button>
        <p className="mt-5 text-center text-sm">New to EstateHub Elite? <Link href="/register" className="font-bold text-[#9d8954]">Create account</Link></p>
      </form>
    </main>
  );
}
