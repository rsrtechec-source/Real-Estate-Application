"use client";

import { useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api";

export default function ContactPage() {
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setMessage("");
    setLoading(true);
    const form = new FormData(event.currentTarget);
    const formElement = event.currentTarget;
    try {
      const response = await apiFetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.get("name"),
          email: form.get("email"),
          phone: form.get("phone"),
          subject: form.get("subject"),
          message: form.get("message"),
        }),
      });
      const result = await response.json();
      if (response.ok) {
        setMessage("Your message has been received. Our team will follow up using your contact details.");
        formElement.reset();
      } else {
        setError(result.error ?? "Unable to send your message.");
      }
    } catch {
      setError("Could not reach the service. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#f7f9fb] px-5 py-12">
      <section className="mx-auto max-w-2xl rounded-2xl bg-white p-8 card-shadow">
        <Link href="/" className="text-sm font-bold uppercase tracking-widest text-[#087f5b]">EstateHub Elite</Link>
        <h1 className="mt-4 text-3xl font-bold">Contact our team</h1>
        <p className="mt-2 text-slate-600">Tell us how we can help and we’ll get back to you.</p>
        {message&&<p role="status" className="mt-5 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-900">{message}</p>}
        {error&&<p role="alert" className="mt-5 rounded-lg bg-red-50 p-4 text-sm text-red-700">{error}</p>}
        <form onSubmit={submit} className="mt-6 grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-semibold">Full name<input name="name" required maxLength={100} autoComplete="name" className="mt-2 h-12 w-full rounded-lg border px-4"/></label>
          <label className="text-sm font-semibold">Email<input name="email" type="email" required maxLength={254} autoComplete="email" className="mt-2 h-12 w-full rounded-lg border px-4"/></label>
          <label className="text-sm font-semibold">Phone (optional)<input name="phone" type="tel" maxLength={24} autoComplete="tel" className="mt-2 h-12 w-full rounded-lg border px-4"/></label>
          <label className="text-sm font-semibold">Subject (optional)<input name="subject" maxLength={160} className="mt-2 h-12 w-full rounded-lg border px-4"/></label>
          <label className="sm:col-span-2 text-sm font-semibold">Message<textarea name="message" required minLength={10} maxLength={3000} className="mt-2 min-h-36 w-full rounded-lg border p-4"/></label>
          <button disabled={loading} className="h-12 rounded-lg bg-[#087f5b] px-6 font-bold text-white disabled:opacity-60">{loading?"Sending...":"Send message"}</button>
        </form>
      </section>
    </main>
  );
}
