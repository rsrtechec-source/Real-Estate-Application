"use client";
import { useState } from "react";
import Link from "next/link";
import { Building2 } from "lucide-react";
import { apiFetch } from "@/lib/api";

export default function PostProperty(){
 const [success,setSuccess]=useState(false);const [error,setError]=useState("");const [loading,setLoading]=useState(false);
 async function submit(e:React.FormEvent<HTMLFormElement>){
   e.preventDefault();setError("");setLoading(true);
   const f=new FormData(e.currentTarget);
   const token=localStorage.getItem("estatezen_token");
   if(!token){setError("Please login as an owner or agent before posting.");setLoading(false);return}
   const transactionType=String(f.get("transactionType"));
   const price=Number(f.get("price"));
   const body={
     title:f.get("title"),category:f.get("category"),transactionType,price,
     monthlyRent:transactionType==="RENT"?price:undefined,
     address:f.get("address"),state:f.get("state"),city:f.get("city"),locality:f.get("locality"),
     pinCode:f.get("pinCode"),bhk:Number(f.get("bhk"))||undefined,description:f.get("description"),
   };
   try{
     const response=await apiFetch("/api/properties",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
     const result=await response.json();
     if(response.ok)setSuccess(true);else setError(response.status===401?"Your session expired. Please sign in again.":result.error??"Unable to submit property.");
   }catch{setError("Unable to reach the service. Please try again.");}
   finally{setLoading(false)}
 }
 return <main className="min-h-screen bg-[#f4f7fa]"><header className="bg-white nav-shadow"><div className="container flex h-20 items-center"><Link href="/" className="flex items-center gap-2"><span className="grid h-10 w-10 place-items-center rounded-xl bg-[#087f5b] text-white"><Building2/></span><span className="text-xl font-bold">EstateZen</span></Link></div></header><div className="container py-10"><form onSubmit={submit} className="mx-auto max-w-3xl rounded-2xl bg-white p-8 card-shadow"><p className="text-sm font-bold uppercase tracking-widest text-[#087f5b]">Sell or rent</p><h1 className="mt-2 text-3xl font-bold">Post a property</h1>{success&&<p role="status" className="mt-5 rounded-lg bg-emerald-50 p-4 font-semibold text-[#087f5b]">Property submitted for approval.</p>}{error&&<p role="alert" className="mt-5 rounded-lg bg-red-50 p-4 text-sm text-red-700">{error}{error.includes("sign in")&&<> <Link href="/login" className="font-bold underline">Login</Link></>}</p>}<div className="mt-7 grid gap-5 md:grid-cols-2"><label className="md:col-span-2 text-sm font-bold">Property title<input name="title" required minLength={5} className="mt-2 h-12 w-full rounded-lg border px-4"/></label><label className="text-sm font-bold">Category<select name="category" className="mt-2 h-12 w-full rounded-lg border px-4"><option>Apartment</option><option>Villa</option><option>Independent House</option><option>Office Space</option><option>Retail Shop</option></select></label><label className="text-sm font-bold">Purpose<select name="transactionType" className="mt-2 h-12 w-full rounded-lg border px-4"><option value="SALE">Sell</option><option value="RENT">Rent</option><option value="LEASE">Lease</option></select></label><label className="text-sm font-bold">Price<input name="price" type="number" min="1" step="1" required className="mt-2 h-12 w-full rounded-lg border px-4"/></label><label className="text-sm font-bold">BHK<select name="bhk" className="mt-2 h-12 w-full rounded-lg border px-4"><option value="">Not applicable</option><option>1</option><option>2</option><option>3</option><option>4</option></select></label><label className="text-sm font-bold">City<input name="city" required className="mt-2 h-12 w-full rounded-lg border px-4"/></label><label className="text-sm font-bold">State<input name="state" required className="mt-2 h-12 w-full rounded-lg border px-4"/></label><label className="text-sm font-bold">Locality<input name="locality" required className="mt-2 h-12 w-full rounded-lg border px-4"/></label><label className="text-sm font-bold">PIN code<input name="pinCode" required className="mt-2 h-12 w-full rounded-lg border px-4"/></label><label className="md:col-span-2 text-sm font-bold">Address<input name="address" required className="mt-2 h-12 w-full rounded-lg border px-4"/></label><label className="md:col-span-2 text-sm font-bold">Description<textarea name="description" required minLength={20} className="mt-2 min-h-28 w-full rounded-lg border p-4"/></label></div><button disabled={loading||success} className="mt-6 h-12 rounded-lg bg-[#087f5b] px-8 font-bold text-white disabled:opacity-60">{loading?"Submitting...":"Submit for Approval"}</button></form></div></main>
}
