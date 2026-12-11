"use client";

import { useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setLoading(true);
    try {
      const response = await apiFetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const result = await response.json();
      if (!response.ok) setError(result.error ?? "Unable to request a password reset.");
      else setMessage("If an account exists for that email, a password reset link has been sent.");
    } catch {
      setError("Could not reach the service. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-[#f3efe6] px-5">
      <form onSubmit={submit} className="w-full max-w-md rounded-sm bg-white p-8 card-shadow">
        <p className="text-sm font-bold uppercase tracking-widest text-[#9d8954]">EstateHub Elite</p>
        <h1 className="mt-4 text-3xl font-bold">Reset your password</h1>
        <p className="mt-2 text-slate-500">We’ll email a secure, time-limited reset link if the account exists.</p>
        {message && <p role="status" className="mt-5 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-900">{message}</p>}
        {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 p-4 text-sm text-red-700">{error}</p>}
        <label className="mt-6 block text-sm font-bold">Email
          <input value={email} onChange={(event) => setEmail(event.target.value)} type="email" required autoComplete="email" className="mt-2 h-12 w-full rounded-lg border px-4"/>
        </label>
        <button disabled={loading} className="mt-5 h-12 w-full rounded-lg bg-[#087f5b] font-bold text-white disabled:opacity-60">
          {loading ? "Sending..." : "Send reset link"}
        </button>
        <Link href="/login" className="mt-5 block text-center text-sm font-bold text-[#087f5b]">Back to login</Link>
      </form>
    </main>
  );
}
