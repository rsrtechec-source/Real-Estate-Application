"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Building2, Heart, MapPin, SlidersHorizontal } from "lucide-react";
import { apiFetch } from "@/lib/api";

type Property = { id:string;slug:string;title:string;category:string;transactionType:string;price:number;monthlyRent?:number;locality:string;city:string;bhk?:number;bathrooms?:number;carpetArea?:number;verified:boolean;images:string[] };

function SearchResults() {
  const params=useSearchParams();
  const searchParams=params.toString();
  const [items,setItems]=useState<Property[]>([]);
  const [error,setError]=useState("");
  const [pageState,setPageState]=useState({searchParams:"",page:1});
  const page=pageState.searchParams===searchParams?pageState.page:1;
  const setPage=(nextPage:number|((currentPage:number)=>number))=>setPageState({searchParams,page:typeof nextPage==="function"?nextPage(page):nextPage});
  const [totalPages,setTotalPages]=useState(1);
  const [total,setTotal]=useState(0);
  const [loadedKey,setLoadedKey]=useState("");
  const [savedIds,setSavedIds]=useState<Set<string>>(new Set());
  const [comparedIds,setComparedIds]=useState<Set<string>>(new Set());
  const requestKey=`${searchParams}:${page}`;
  const loading=loadedKey!==requestKey;

  useEffect(()=>{
    let active=true;
    const query=new URLSearchParams(searchParams);
    query.set("page",String(page));
    apiFetch(`/api/properties?${query}`)
      .then(async r=>{const d=await r.json();if(!active)return;if(!r.ok){setError(d.error??"Unable to search properties.");setItems([]);setTotal(0);return}setError("");setItems(d.data?.items??[]);setTotal(d.data?.pagination?.total??0);setTotalPages(d.data?.pagination?.totalPages??1)})
      .catch(()=>{if(active){setError("Unable to reach the property service.");setItems([])}})
      .finally(()=>{if(active)setLoadedKey(requestKey)});
    return ()=>{active=false};
  },[requestKey,searchParams,page]);

  useEffect(()=>{
    if(!localStorage.getItem("estatezen_token"))return;
    let active=true;
    apiFetch("/api/favourites").then(async r=>{if(!r.ok)return;const d=await r.json();if(active)setSavedIds(new Set((d.data??[]).map((p:Property)=>p.id))) }).catch(()=>{if(active)setError("Unable to load saved properties.")});
    apiFetch("/api/comparisons").then(async r=>{if(!r.ok)return;const d=await r.json();if(active)setComparedIds(new Set((d.data??[]).map((p:Property)=>p.id))) }).catch(()=>{if(active)setError("Unable to load property comparisons.")});
    return ()=>{active=false};
  },[]);

  const price=(p:Property)=>p.transactionType==="RENT"?`₹${((p.monthlyRent??0)/1000).toFixed(0)}K/month`:p.price>=10000000?`₹${(p.price/10000000).toFixed(2)} Cr`:`₹${(p.price/100000).toFixed(1)} L`;
  const toggleFavourite=async(event:React.MouseEvent<HTMLButtonElement>,property:Property)=>{
    event.preventDefault();event.stopPropagation();
    const saved=savedIds.has(property.id);
    try{
      const response=await apiFetch(saved?`/api/favourites/${property.id}`:"/api/favourites",{method:saved?"DELETE":"POST",...(saved?{}:{headers:{"Content-Type":"application/json"},body:JSON.stringify({propertyId:property.id})})});
      if(response.status===401){setError("Sign in to save properties.");return}
      const result=await response.json();
      if(!response.ok){setError(result.error??"Unable to update saved properties.");return}
      setSavedIds(current=>{const next=new Set(current);if(saved)next.delete(property.id);else next.add(property.id);return next});
    }catch{setError("Unable to reach the service. Please try again.")}
  };
  const toggleCompare=async(property:Property)=>{
    const compared=comparedIds.has(property.id);
    try{
      const response=await apiFetch(compared?`/api/comparisons/${property.id}`:"/api/comparisons",{method:compared?"DELETE":"POST",...(compared?{}:{headers:{"Content-Type":"application/json"},body:JSON.stringify({propertyId:property.id})})});
      if(response.status===401){setError("Sign in to compare properties.");return}
      const result=await response.json();
      if(!response.ok){setError(result.error??"Unable to update comparisons.");return}
      setComparedIds(current=>{const next=new Set(current);if(compared)next.delete(property.id);else next.add(property.id);return next});
    }catch{setError("Unable to reach the service. Please try again.")}
  };

  return <main className="min-h-screen bg-[#f7f9fb]">
    <header className="bg-[#171815] text-white nav-shadow"><div className="container flex h-20 items-center justify-between"><Link href="/" className="flex items-center gap-2"><span className="grid h-10 w-10 place-items-center border border-[#b8a16a] text-[#d6c79d]"><Building2/></span><span className="text-lg font-bold tracking-[.12em]">ESTATEHUB ELITE</span></Link><Link href="/post-property" className="rounded-sm bg-[#b8a16a] px-5 py-3 text-xs font-bold uppercase tracking-widest text-white">Post Property</Link></div></header>
    <div className="container py-8">
      <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
        <aside className="h-fit rounded-xl border bg-white p-5"><div className="flex items-center gap-2 font-bold"><SlidersHorizontal size={18}/> Filters</div>
          <form action="/search" method="get" onSubmit={()=>setPage(1)} className="mt-5 space-y-4">
            <label className="block text-sm font-semibold">City<input name="city" defaultValue={params.get("city")??""} className="mt-2 h-11 w-full rounded-lg border px-3"/></label>
            <label className="block text-sm font-semibold">Search<input name="q" defaultValue={params.get("q")??""} className="mt-2 h-11 w-full rounded-lg border px-3"/></label>
            <label className="block text-sm font-semibold">Locality<input name="locality" defaultValue={params.get("locality")??""} className="mt-2 h-11 w-full rounded-lg border px-3"/></label>
            <label className="block text-sm font-semibold">Transaction<select name="transactionType" defaultValue={params.get("transactionType")??""} className="mt-2 h-11 w-full rounded-lg border px-3"><option value="">All</option><option value="SALE">Buy</option><option value="RENT">Rent</option><option value="LEASE">Lease</option></select></label>
            <label className="block text-sm font-semibold">Category<input name="category" defaultValue={params.get("category")??""} className="mt-2 h-11 w-full rounded-lg border px-3"/></label>
            <label className="block text-sm font-semibold">BHK<select name="bhk" defaultValue={params.get("bhk")??""} className="mt-2 h-11 w-full rounded-lg border px-3"><option value="">Any</option><option value="1">1</option><option value="2">2</option><option value="3">3</option><option value="4">4+</option></select></label>
            <div className="grid grid-cols-2 gap-3"><label className="block text-sm font-semibold">Min price<input name="minPrice" type="number" min="0" defaultValue={params.get("minPrice")??""} className="mt-2 h-11 w-full rounded-lg border px-3"/></label><label className="block text-sm font-semibold">Max price<input name="maxPrice" type="number" min="0" defaultValue={params.get("maxPrice")??""} className="mt-2 h-11 w-full rounded-lg border px-3"/></label></div>
            <div className="grid grid-cols-2 gap-3"><label className="block text-sm font-semibold">Min area<input name="minArea" type="number" min="0" defaultValue={params.get("minArea")??""} className="mt-2 h-11 w-full rounded-lg border px-3"/></label><label className="block text-sm font-semibold">Max area<input name="maxArea" type="number" min="0" defaultValue={params.get("maxArea")??""} className="mt-2 h-11 w-full rounded-lg border px-3"/></label></div>
            <label className="block text-sm font-semibold">Sort<select name="sort" defaultValue={params.get("sort")??"newest"} className="mt-2 h-11 w-full rounded-lg border px-3"><option value="newest">Latest listings</option><option value="price_asc">Lowest price</option><option value="price_desc">Highest price</option></select></label>
            <button className="h-11 w-full rounded-lg bg-[#087f5b] text-sm font-bold text-white">Apply Filters</button>
            <Link href="/search" className="block text-center text-sm font-semibold text-slate-500">Clear all filters</Link>
          </form>
        </aside>
        <section>
          <div className="mb-5 flex items-center justify-between"><h1 className="text-2xl font-bold">{loading?"Finding properties...":`${total} properties found`}</h1></div>
          {error&&<p role="alert" className="mb-4 rounded-lg bg-amber-50 p-4 text-sm text-amber-900">{error}</p>}
          <div className="grid gap-5 md:grid-cols-2">
            {items.map(p=><article key={p.id} className="property-card overflow-hidden rounded-xl border bg-white"><Link href={`/property/${p.slug}`}>{p.images[0]?<img src={p.images[0]} alt={p.title} className="h-52 w-full object-cover"/>:<div className="grid h-52 place-items-center bg-slate-100 text-sm text-slate-500">No property image</div>}</Link><div className="p-5"><div className="flex justify-between"><p className="font-bold text-[#087f5b]">{price(p)}</p><button type="button" onClick={event=>void toggleFavourite(event,p)} aria-label={savedIds.has(p.id)?"Remove saved property":"Save property"} aria-pressed={savedIds.has(p.id)} className={savedIds.has(p.id)?"text-rose-600":"text-slate-500"}><Heart size={19} fill={savedIds.has(p.id)?"currentColor":"none"}/></button></div><Link href={`/property/${p.slug}`}><h2 className="mt-2 font-bold">{p.title}</h2></Link><p className="mt-2 flex gap-1 text-sm text-slate-500"><MapPin size={15}/>{p.locality}, {p.city}</p><p className="mt-4 border-t pt-4 text-sm text-slate-600">{p.bhk?p.bhk+" BHK · ":""}{p.bathrooms} Baths · {p.carpetArea} sq.ft</p><button type="button" onClick={()=>void toggleCompare(p)} className="mt-4 text-sm font-semibold text-[#087f5b]">{comparedIds.has(p.id)?"Remove from compare":"Add to compare"}</button></div></article>)}
          </div>
          {!loading&&!items.length&&!error&&<div className="rounded-xl border bg-white p-12 text-center"><h2 className="text-xl font-bold">No properties found</h2><p className="mt-2 text-slate-500">Try broadening your location or filters.</p></div>}
          {!loading&&totalPages>1&&<div className="mt-7 flex items-center justify-center gap-4"><button disabled={page<=1} onClick={()=>setPage(value=>Math.max(1,value-1))} className="rounded-lg border px-4 py-2 disabled:opacity-40">Previous</button><span className="text-sm text-slate-600">Page {page} of {totalPages}</span><button disabled={page>=totalPages} onClick={()=>setPage(value=>Math.min(totalPages,value+1))} className="rounded-lg border px-4 py-2 disabled:opacity-40">Next</button></div>}
        </section>
      </div>
    </div>
  </main>;
}

export default function SearchPage() {
  return (
    <Suspense fallback={<main className="grid min-h-screen place-items-center">Loading search...</main>}>
      <SearchResults />
    </Suspense>
  );
}
