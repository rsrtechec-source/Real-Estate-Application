"use client";
import { useState } from "react";
import Link from "next/link";
import { Building2 } from "lucide-react";
import { apiFetch } from "@/lib/api";

export default function RegisterPage() {
  const [error, setError] = useState("");
  const [sentTo, setSentTo] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    if (password !== form.get("confirmPassword")) {
      setError("Passwords do not match.");
      setLoading(false);
      return;
    }
    try {
      const response = await apiFetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.get("name"),
          email: form.get("email"),
          phone: form.get("phone"),
          password,
          role: form.get("role"),
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error ?? "Unable to create your account.");
        return;
      }
      setSentTo(String(result.data.email));
    } catch {
      setError("Could not reach the service. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-[#f3efe6] px-5 py-10">
      <form onSubmit={submit} className="w-full max-w-md rounded-sm bg-white p-8 card-shadow">
        <Link href="/" className="flex items-center gap-2">
          <span className="grid h-10 w-10 place-items-center border border-[#b8a16a] text-[#9d8954]"><Building2/></span>
          <span className="text-xl font-bold tracking-[.08em]">ESTATEHUB ELITE</span>
        </Link>
        <h1 className="mt-8 text-3xl font-bold">Create your account</h1>
        {sentTo ? (
          <div className="mt-5 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-900">
            A verification link was sent to <strong>{sentTo}</strong>. Verify your email before signing in. If it does not arrive, use the resend option on the verification page.
            <Link href="/verify-email" className="mt-3 block font-bold text-[#087f5b]">Resend verification email</Link>
          </div>
        ) : (
          <>
            <p className="mt-2 text-slate-500">Create an account to save properties and manage enquiries.</p>
            {error && <p role="alert" className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
            <div className="mt-6 grid gap-4">
              <label className="text-sm font-bold">Full name<input name="name" autoComplete="name" required className="mt-2 h-12 w-full rounded-lg border px-4"/></label>
              <label className="text-sm font-bold">Email<input name="email" type="email" autoComplete="email" required className="mt-2 h-12 w-full rounded-lg border px-4"/></label>
              <label className="text-sm font-bold">Phone<input name="phone" type="tel" autoComplete="tel" required className="mt-2 h-12 w-full rounded-lg border px-4"/></label>
              <label className="text-sm font-bold">I am a
                <select name="role" className="mt-2 h-12 w-full rounded-lg border px-4">
                  <option value="BUYER">Buyer / Tenant</option>
                  <option value="OWNER">Property Owner</option>
                  <option value="AGENT">Real Estate Agent</option>
                </select>
              </label>
              <label className="text-sm font-bold">Password<input name="password" type="password" autoComplete="new-password" minLength={12} required className="mt-2 h-12 w-full rounded-lg border px-4"/></label>
              <label className="text-sm font-bold">Confirm password<input name="confirmPassword" type="password" autoComplete="new-password" minLength={12} required className="mt-2 h-12 w-full rounded-lg border px-4"/></label>
              <label className="flex items-start gap-2 text-sm text-slate-600">
                <input type="checkbox" required className="mt-1"/>
                <span>I agree to the <Link href="/terms" className="font-semibold text-[#087f5b]">terms and conditions</Link> and <Link href="/privacy" className="font-semibold text-[#087f5b]">privacy policy</Link>.</span>
              </label>
            </div>
            <button disabled={loading} className="mt-6 h-12 w-full rounded-lg bg-[#087f5b] font-bold text-white disabled:opacity-60">
              {loading ? "Creating account..." : "Create Account"}
            </button>
            <p className="mt-5 text-center text-sm">Already have an account? <Link href="/login" className="font-bold text-[#087f5b]">Login</Link></p>
          </>
        )}
      </form>
    </main>
  );
}
