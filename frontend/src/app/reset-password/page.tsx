"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { apiFetch } from "@/lib/api";

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token") ?? "";
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setLoading(true);
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    if (password !== form.get("confirmPassword")) {
      setError("Passwords do not match.");
      setLoading(false);
      return;
    }
    try {
      const response = await apiFetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const result = await response.json();
      if (!response.ok) setError(result.error ?? "Unable to reset your password.");
      else setMessage("Your password has been updated. Sign in with your new password.");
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
        <h1 className="mt-4 text-3xl font-bold">Choose a new password</h1>
        {message && <p role="status" className="mt-5 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-900">{message}</p>}
        {error && <p role="alert" className="mt-5 rounded-lg bg-red-50 p-4 text-sm text-red-700">{error}</p>}
        {!message && (
          <>
            <label className="mt-6 block text-sm font-bold">New password
              <input name="password" type="password" minLength={12} required autoComplete="new-password" className="mt-2 h-12 w-full rounded-lg border px-4"/>
            </label>
            <label className="mt-4 block text-sm font-bold">Confirm password
              <input name="confirmPassword" type="password" minLength={12} required autoComplete="new-password" className="mt-2 h-12 w-full rounded-lg border px-4"/>
            </label>
            <button disabled={loading || !token} className="mt-5 h-12 w-full rounded-lg bg-[#087f5b] font-bold text-white disabled:opacity-60">
              {loading ? "Updating..." : "Update password"}
            </button>
          </>
        )}
        {!token && <p className="mt-4 text-sm text-red-700">This reset link is invalid or missing.</p>}
        <Link href="/login" className="mt-5 block text-center text-sm font-bold text-[#087f5b]">Back to login</Link>
      </form>
    </main>
  );
}

export default function ResetPasswordPage() {
  return <Suspense fallback={<main className="grid min-h-screen place-items-center">Loading...</main>}><ResetPasswordForm/></Suspense>;
}
