"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { apiFetch } from "@/lib/api";

function VerificationContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token");
  const verificationStarted = useRef(false);
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!token || verificationStarted.current) return;
    verificationStarted.current = true;
    let active = true;
    apiFetch("/api/auth/verify-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token }),
    }).then(async (response) => {
      const result = await response.json();
      if (!active) return;
      if (response.ok) setMessage("Your email is verified. You can now sign in.");
      else setError(result.error ?? "This verification link is invalid or expired.");
    }).catch(() => {
      if (active) setError("Could not reach the service. Please try again.");
    });
    return () => { active = false; };
  }, [token]);

  async function resend(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setLoading(true);
    try {
      const response = await apiFetch("/api/auth/verification/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const result = await response.json();
      if (!response.ok) setError(result.error ?? "Unable to resend verification email.");
      else setMessage("If the account needs verification, a new link has been sent.");
    } catch {
      setError("Could not reach the service. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-[#f3efe6] px-5">
      <section className="w-full max-w-md rounded-sm bg-white p-8 card-shadow">
        <p className="text-sm font-bold uppercase tracking-widest text-[#9d8954]">EstateHub Elite</p>
        <h1 className="mt-4 text-3xl font-bold">Verify your email</h1>
        {message && <p role="status" className="mt-5 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-900">{message}</p>}
        {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 p-4 text-sm text-red-700">{error}</p>}
        {!token && (
          <form onSubmit={resend} className="mt-6">
            <p className="text-slate-600">Enter your account email and we’ll send a new verification link if verification is still needed.</p>
            <label className="mt-5 block text-sm font-bold">Email
              <input value={email} onChange={(event) => setEmail(event.target.value)} type="email" required className="mt-2 h-12 w-full rounded-lg border px-4"/>
            </label>
            <button disabled={loading} className="mt-5 h-12 w-full rounded-lg bg-[#087f5b] font-bold text-white disabled:opacity-60">
              {loading ? "Sending..." : "Resend verification"}
            </button>
          </form>
        )}
        <Link href="/login" className="mt-6 block text-center text-sm font-bold text-[#087f5b]">Go to login</Link>
      </section>
    </main>
  );
}

export default function VerifyEmailPage() {
  return <Suspense fallback={<main className="grid min-h-screen place-items-center">Loading...</main>}><VerificationContent/></Suspense>;
}
