"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Building2, MapPin, ShieldCheck } from "lucide-react";
import { apiFetch } from "@/lib/api";

type Property={id:string;slug:string;title:string;description:string;price:number;monthlyRent?:number;transactionType:string;locality:string;city:string;pinCode:string;bhk?:number;bathrooms?:number;carpetArea?:number;verified:boolean;amenities:string[];images:string[]};

function PropertyDetails(){
  const {slug}=useParams<{slug:string}>();
  const [property,setProperty]=useState<Property|null>(null);
  const [sent,setSent]=useState(false);
  const [loadError,setLoadError]=useState("");
  const [formError,setFormError]=useState("");
  const [scheduleOpen,setScheduleOpen]=useState(false);
  const [visitMessage,setVisitMessage]=useState("");
  const [visitError,setVisitError]=useState("");
  useEffect(()=>{
    let active=true;
    apiFetch(`/api/properties/${slug}`)
      .then(async r=>{const d=await r.json();if(!active)return;if(r.ok)setProperty(d.data);else setLoadError(d.error??"Property unavailable")})
      .catch(()=>{if(active)setLoadError("Unable to load this property. Please try again.")});
    return ()=>{active=false};
  },[slug]);
  const submit=async(e:React.FormEvent<HTMLFormElement>)=>{
    e.preventDefault();setFormError("");
    const form=new FormData(e.currentTarget);
    try {
      const r=await apiFetch("/api/enquiries",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({propertyId:property?.id,name:form.get("name"),email:form.get("email"),phone:form.get("phone"),message:form.get("message")})});
      const d=await r.json();
      if(r.ok)setSent(true);else setFormError(d.error??"Unable to send your enquiry.");
    } catch {setFormError("Unable to reach the service. Please try again.");}
  };
  const requestVisit=async(e:React.FormEvent<HTMLFormElement>)=>{
    e.preventDefault();setVisitError("");setVisitMessage("");
    const form=new FormData(e.currentTarget);
    const date=String(form.get("date")??"");
    try {
      const r=await apiFetch("/api/visits",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({propertyId:property?.id,date:new Date(`${date}T00:00:00.000Z`).toISOString(),timeSlot:form.get("timeSlot"),notes:form.get("notes")})});
      const d=await r.json();
      if(r.ok){setVisitMessage("Your visit request has been submitted.");setScheduleOpen(false)}
      else setVisitError(r.status===401?"Please sign in before requesting a visit.":d.error??"Unable to request this visit.");
    } catch {setVisitError("Unable to reach the service. Please try again.");}
  };
  if(!property)return <main className="grid min-h-screen place-items-center"><div className="text-center"><p>{loadError||"Loading property..."}</p>{loadError&&<Link href="/search" className="mt-4 inline-block font-bold text-[#087f5b]">Browse properties</Link>}</div></main>;
  const price=property.transactionType==="RENT"?`₹${((property.monthlyRent??0)/1000).toFixed(0)}K / month`:property.price>=10000000?`₹${(property.price/10000000).toFixed(2)} Cr`:`₹${(property.price/100000).toFixed(1)} L`;
  return <main className="min-h-screen bg-[#f7f9fb]">  <header className="bg-[#171815] text-white nav-shadow"><div className="container flex h-20 items-center justify-between"><Link href="/" className="flex items-center gap-2"><span className="grid h-10 w-10 place-items-center border border-[#b8a16a] text-[#d6c79d]"><Building2/></span><span className="text-lg font-bold tracking-[.12em]">ESTATEHUB ELITE</span></Link></div></header>
    <div className="container py-8"><div className="grid gap-8 lg:grid-cols-[1fr_380px]"><section>{property.images[0]?<img src={property.images[0]} alt={property.title} className="h-[420px] w-full rounded-2xl object-cover"/>:<div className="grid h-[420px] place-items-center rounded-2xl bg-slate-100 text-slate-500">No property image available</div>}<div className="mt-6 rounded-2xl bg-white p-6 card-shadow"><div className="flex items-start justify-between"><div><p className="text-2xl font-bold text-[#087f5b]">{price}</p><h1 className="mt-2 text-3xl font-bold">{property.title}</h1><p className="mt-2 flex gap-1 text-slate-500"><MapPin size={17}/>{property.locality}, {property.city} {property.pinCode}</p></div>{property.verified&&<span className="inline-flex gap-1 rounded-full bg-emerald-50 px-3 py-2 text-sm font-bold text-[#087f5b]"><ShieldCheck size={18}/>Verified</span>}</div><div className="mt-6 grid grid-cols-3 gap-3 border-y py-5 text-center"><div><p className="font-bold">{property.bhk??"-"} BHK</p><p className="text-sm text-slate-500">Configuration</p></div><div><p className="font-bold">{property.bathrooms} Baths</p><p className="text-sm text-slate-500">Bathrooms</p></div><div><p className="font-bold">{property.carpetArea} sq.ft</p><p className="text-sm text-slate-500">Carpet area</p></div></div><h2 className="mt-6 text-xl font-bold">About this property</h2><p className="mt-3 leading-7 text-slate-600">{property.description}</p><h2 className="mt-7 text-xl font-bold">Amenities</h2><div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-3">{property.amenities.map(a=><span key={a} className="rounded-lg bg-slate-50 px-4 py-3 text-sm">{a}</span>)}</div></div></section>
      <aside className="h-fit rounded-2xl bg-white p-6 card-shadow lg:sticky lg:top-28"><h2 className="text-xl font-bold">Interested in this property?</h2>{sent?<div role="status" className="mt-5 rounded-lg bg-emerald-50 p-4 text-sm font-semibold text-[#087f5b]">Your enquiry has been sent successfully.</div>:<form onSubmit={submit} className="mt-5 space-y-3"><input name="name" required placeholder="Your name" autoComplete="name" className="h-12 w-full rounded-lg border px-4 outline-none"/><input name="email" type="email" required placeholder="Email address" autoComplete="email" className="h-12 w-full rounded-lg border px-4 outline-none"/><input name="phone" type="tel" required placeholder="Phone number" autoComplete="tel" className="h-12 w-full rounded-lg border px-4 outline-none"/><textarea name="message" defaultValue="I am interested in this property. Please contact me." required className="min-h-24 w-full rounded-lg border p-4 outline-none"/>{formError&&<p role="alert" className="text-sm text-red-700">{formError}</p>}<button className="h-12 w-full rounded-lg bg-[#087f5b] font-bold text-white">Send Enquiry</button></form>}
        <button type="button" onClick={()=>{setScheduleOpen(!scheduleOpen);setVisitError("");setVisitMessage("")}} className="mt-3 h-12 w-full rounded-lg border border-[#087f5b] font-bold text-[#087f5b]">{scheduleOpen?"Close visit form":"Schedule a Visit"}</button>
        {visitMessage&&<p role="status" className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-[#087f5b]">{visitMessage}</p>}
        {scheduleOpen&&<form onSubmit={requestVisit} className="mt-4 space-y-3"><label className="block text-sm font-semibold">Preferred date<input name="date" type="date" required className="mt-2 h-11 w-full rounded-lg border px-3"/></label><label className="block text-sm font-semibold">Time slot<select name="timeSlot" required className="mt-2 h-11 w-full rounded-lg border px-3"><option value="">Select a time</option><option>10:00-11:00</option><option>11:00-12:00</option><option>12:00-13:00</option><option>14:00-15:00</option><option>15:00-16:00</option><option>16:00-17:00</option></select></label><textarea name="notes" placeholder="Notes (optional)" maxLength={1000} className="min-h-20 w-full rounded-lg border p-3"/>{visitError&&<p role="alert" className="text-sm text-red-700">{visitError}{visitError.startsWith("Please sign in")&&<> <Link href="/login" className="font-bold underline">Login</Link></>}</p>}<button className="h-11 w-full rounded-lg bg-[#087f5b] font-bold text-white">Request visit</button></form>}
      </aside>
    </div></div>
  </main>
}

export default function PropertyPage() {
  return (
    <Suspense fallback={<main className="grid min-h-screen place-items-center">Loading property...</main>}>
      <PropertyDetails />
    </Suspense>
  );
}
