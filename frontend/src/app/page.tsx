"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowRight, Bath, BedDouble, Heart, MapPin, Menu, Search, ShieldCheck, Square, X } from "lucide-react";
import { apiFetch } from "@/lib/api";

type Property = {
  id:string; slug:string; title:string; description:string; category:string; locality:string; city:string; state:string; bhk?:number;
  bathrooms?:number; carpetArea?:number; price:number; monthlyRent?:number;
  transactionType:"SALE"|"RENT"|"LEASE"; verified:boolean; images:string[];
};

const projectGallery = [
  "https://images.unsplash.com/photo-1600607687920-4e2a09cf159d?auto=format&fit=crop&w=1800&q=88",
  "https://images.unsplash.com/photo-1600566753086-00f18fb6b3ea?auto=format&fit=crop&w=1800&q=88",
  "https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?auto=format&fit=crop&w=1800&q=88",
  "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=1800&q=88",
];

const categories = [
  ["Luxury Apartments","https://images.unsplash.com/photo-1600607687920-4e2a09cf159d?auto=format&fit=crop&w=900&q=85","Apartment"],
  ["Independent Villas","https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=900&q=85","Villa"],
  ["Residential Plots","https://images.unsplash.com/photo-1500530855697-b586d89ba3ee?auto=format&fit=crop&w=900&q=85","Plot"],
  ["Premium Penthouses","https://images.unsplash.com/photo-1600566753086-00f18fb6b3ea?auto=format&fit=crop&w=900&q=85","Penthouse"],
  ["Commercial Spaces","https://images.unsplash.com/photo-1497366754035-f200968a6e72?auto=format&fit=crop&w=900&q=85","Office Space"],
  ["PG & Co-living","https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?auto=format&fit=crop&w=900&q=85","PG"],
];

const locations = [
  ["Bengaluru","https://images.unsplash.com/photo-1596176530529-78163a4f7af2?auto=format&fit=crop&w=800&q=82"],
  ["Hyderabad","https://images.unsplash.com/photo-1572431447238-425af66a273b?auto=format&fit=crop&w=800&q=82"],
  ["Mumbai","https://images.unsplash.com/photo-1529253355930-ddbe423a2ac7?auto=format&fit=crop&w=800&q=82"],
  ["Pune","https://images.unsplash.com/photo-1570168007204-dfb528c6958f?auto=format&fit=crop&w=800&q=82"],
  ["Delhi NCR","https://images.unsplash.com/photo-1587474260584-136574528ed5?auto=format&fit=crop&w=800&q=82"],
  ["Ahmedabad","https://images.unsplash.com/photo-1598091927241-0ebcb5ba0e43?auto=format&fit=crop&w=800&q=82"],
];

function formatPrice(property:Property) {
  return property.transactionType === "RENT"
    ? `₹${Math.round((property.monthlyRent ?? 0)/1000)}K / month`
    : property.price >= 10000000
      ? `₹${(property.price/10000000).toFixed(2)} Cr`
      : `₹${(property.price/100000).toFixed(1)} L`;
}

export default function Home() {
  const [properties,setProperties] = useState<Property[]>([]);
  const [featuredProperty,setFeaturedProperty] = useState<Property|null>(null);
  const [tab,setTab] = useState("BUY");
  const [city,setCity] = useState("");
  const [propertyType,setPropertyType] = useState("");
  const [minPrice,setMinPrice] = useState("");
  const [maxPrice,setMaxPrice] = useState("");
  const [propertyError,setPropertyError] = useState("");
  const [savedIds,setSavedIds] = useState<Set<string>>(new Set());
  const [menu,setMenu] = useState(false);
  const [scrolled,setScrolled] = useState(false);

  useEffect(() => {
    let active=true;
    apiFetch("/api/properties?limit=6")
      .then(async r=>{const data=await r.json();if(!active)return;if(r.ok)setProperties(data.data?.items??[]);else setPropertyError(data.error??"Property listings are unavailable.")})
      .catch(()=>{if(active)setPropertyError("Unable to reach the property service.")});
    apiFetch("/api/properties/featured?limit=1")
      .then(async r=>{const data=await r.json();if(!active)return;if(r.ok)setFeaturedProperty(data.data?.[0]??null);else setPropertyError(data.error??"Featured listing is unavailable.")})
      .catch(()=>{if(active)setPropertyError("Unable to reach the featured listings service.")});
    if(localStorage.getItem("estatezen_token")){
      apiFetch("/api/favourites").then(async r=>{if(!r.ok)return;const data=await r.json();if(active)setSavedIds(new Set((data.data??[]).map((p:Property)=>p.id)))}).catch(()=>{if(active)setPropertyError("Unable to load saved properties.")});
    }
    const onScroll = () => setScrolled(window.scrollY > 40);
    window.addEventListener("scroll",onScroll);
    return () => { active=false;window.removeEventListener("scroll",onScroll); };
  },[]);

  const searchParams=new URLSearchParams();
  searchParams.set("transactionType",tab==="RENT"?"RENT":"SALE");
  if(city.trim())searchParams.set("city",city.trim());
  const category=tab==="PG"?"PG":tab==="COMMERCIAL"?"Office Space":propertyType;
  if(category)searchParams.set("category",category);
  if(minPrice)searchParams.set("minPrice",minPrice);
  if(maxPrice)searchParams.set("maxPrice",maxPrice);
  const searchUrl = `/search?${searchParams.toString()}`;
  const toggleSave=async(event:React.MouseEvent<HTMLButtonElement>,property:Property)=>{
    event.preventDefault();event.stopPropagation();
    const saved=savedIds.has(property.id);
    try{
      const response=await apiFetch(saved?`/api/favourites/${property.id}`:"/api/favourites",{method:saved?"DELETE":"POST",...(saved?{}:{headers:{"Content-Type":"application/json"},body:JSON.stringify({propertyId:property.id})})});
      const data=await response.json();
      if(!response.ok){setPropertyError(data.error??(response.status===401?"Sign in to save properties.":"Unable to update saved properties."));return}
      setSavedIds(current=>{const next=new Set(current);if(saved)next.delete(property.id);else next.add(property.id);return next});
    }catch{setPropertyError("Unable to reach the service. Please try again.")}
  };

  return (
    <main className="elite-page">
      <header className={`elite-nav ${scrolled?"is-scrolled":""}`}>
        <div className="elite-nav-inner">
          <Link href="/" className="elite-logo" aria-label="EstateHub Elite home">
            <span className="logo-mark"><span>EH</span></span>
            <span className="logo-copy"><strong>ESTATEHUB</strong><small>ELITE</small></span>
          </Link>
          <nav className="desktop-nav" aria-label="Primary navigation">
            <Link href="/">Home</Link><Link href="/search?transactionType=SALE">Buy</Link><Link href="/search?transactionType=RENT">Rent</Link>
            <Link href="/search?category=PG">PG / Co-living</Link><Link href="/search?category=Office+Space">Commercial</Link>
            <Link href="#projects">New Projects</Link><Link href="/search">Agents</Link>
          </nav>
          <div className="nav-actions">
            <Link href="/login" className="nav-login">Login</Link>
            <Link href="/post-property" className="nav-post">Post Property <ArrowRight size={15}/></Link>
          </div>
          <button className="menu-button" onClick={()=>setMenu(!menu)} aria-label="Toggle navigation">{menu?<X/>:<Menu/>}</button>
        </div>
        {menu&&<nav className="mobile-nav"><Link href="/">Home</Link><Link href="/search?transactionType=SALE">Buy</Link><Link href="/search?transactionType=RENT">Rent</Link><Link href="#projects">New Projects</Link><Link href="/login">Login</Link><Link href="/post-property">Post Property</Link></nav>}
      </header>

      <section className="elite-hero">
        <div className="hero-image" style={{backgroundImage:`url(${projectGallery[0]})`}} />
        <div className="hero-shade" />
        <div className="hero-content">
          <p className="eyebrow"><span /> Curated addresses for exceptional lives</p>
          <h1>Discover Spaces<br/><em>That Define Your Lifestyle.</em></h1>
          <p className="hero-subtitle">Exceptional properties. Extraordinary possibilities. Find your perfect address.</p>
          <div className="elite-search">
            <div className="search-tabs">
              {["BUY","RENT","PG","COMMERCIAL","NEW PROJECTS"].map(t=><button key={t} onClick={()=>setTab(t)} className={tab===t?"active":""}>{t}</button>)}
            </div>
            <div className="search-fields">
              <label><span>City</span><input value={city} onChange={e=>setCity(e.target.value)} placeholder="Where do you want to live?" /></label>
              <label><span>Property type</span><select value={propertyType} onChange={event=>setPropertyType(event.target.value)}><option value="">All properties</option><option value="Apartment">Apartment</option><option value="Villa">Villa</option><option value="Plot">Plot</option><option value="Office Space">Commercial</option></select></label>
              <label><span>Budget</span><select defaultValue="" onChange={event=>{const [min,max]=event.target.value.split("-");setMinPrice(min??"");setMaxPrice(max??"")}}><option value="">Any budget</option><option value="0-5000000">Under ₹50 lakh</option><option value="5000000-10000000">₹50 lakh – ₹1 crore</option><option value="10000000-">Above ₹1 crore</option></select></label>
              <Link href={searchUrl} className="search-submit"><Search size={18}/> Explore Properties</Link>
            </div>
          </div>
        </div>
        <a className="scroll-cue" href="#collections"><span>Explore</span><ArrowDown size={16}/></a>
      </section>

      <section id="collections" className="collection-section">
        <div className="elite-container">
          <div className="section-heading">
            <div><p className="section-kicker">Curated Collection</p><h2>Exceptional homes,<br/><em>selected for you.</em></h2></div>
            <Link href="/search" className="text-link">View all properties <ArrowRight size={16}/></Link>
          </div>
          <div className="property-track">
            {propertyError&&!properties.length&&<p role="alert" className="rounded border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">{propertyError}</p>}
            {!propertyError&&!properties.length&&<p className="rounded border bg-white p-4 text-sm text-slate-600">No published properties are available yet.</p>}
            {properties.slice(0,4).map(property=>(
              <article className="luxury-property" key={property.id}>
                <Link href={`/property/${property.slug}`} className="property-image">
                  {property.images[0]?<img src={property.images[0]} alt={property.title}/>:<span className="grid h-full place-items-center bg-slate-100 text-sm text-slate-500">No property image</span>}
                  {property.verified&&<span className="verified"><ShieldCheck size={14}/> Verified</span>}
                  <button type="button" onClick={event=>void toggleSave(event,property)} className="wishlist" aria-label={savedIds.has(property.id)?"Remove saved property":"Save property"} aria-pressed={savedIds.has(property.id)}><Heart size={17} fill={savedIds.has(property.id)?"currentColor":"none"}/></button>
                </Link>
                <div className="property-copy">
                  <p className="property-location"><MapPin size={14}/>{property.locality}, {property.city}</p>
                  <h3><Link href={`/property/${property.slug}`}>{property.title}</Link></h3>
                  <div className="property-meta">
                    {property.bhk&&<span><BedDouble size={15}/>{property.bhk} BHK</span>}
                    {property.bathrooms&&<span><Bath size={15}/>{property.bathrooms} Baths</span>}
                    {property.carpetArea&&<span><Square size={15}/>{property.carpetArea} sq.ft</span>}
                  </div>
                  <div className="property-footer"><strong>{formatPrice(property)}</strong><Link href={`/property/${property.slug}`}>View details <ArrowRight size={14}/></Link></div>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      {featuredProperty&&<section id="projects" className="project-feature">
        <div className="project-stage">
          {featuredProperty.images.length>0?<img src={featuredProperty.images[0]} alt={featuredProperty.title}/>:<div className="project-stage-shade"/>}
          <div className="project-stage-shade" />
        </div>
        <div className="project-panel">
          <p className="section-kicker">Featured Property</p>
          <h2>{featuredProperty.title}</h2>
          <p className="developer">{featuredProperty.locality}, {featuredProperty.city}{featuredProperty.state?`, ${featuredProperty.state}`:""}</p>
          <p className="project-description">{featuredProperty.description}</p>
          <div className="project-stats"><div><strong>{formatPrice(featuredProperty)}</strong><span>{featuredProperty.transactionType==="RENT"?"Monthly rent":"Asking price"}</span></div><div><strong>{featuredProperty.bhk?`${featuredProperty.bhk} BHK`:"—"}</strong><span>Configuration</span></div><div><strong>{featuredProperty.carpetArea?`${featuredProperty.carpetArea} sq.ft`:"—"}</strong><span>Carpet area</span></div></div>
          <div className="project-actions"><Link href={`/property/${featuredProperty.slug}`} className="gold-button">Explore property</Link><Link href="/search?sort=newest" className="outline-button">View all listings</Link></div>
        </div>
      </section>}

      <section className="category-section">
        <div className="elite-container">
          <div className="section-heading compact"><div><p className="section-kicker">Explore by Category</p><h2>Find the space<br/><em>that suits you.</em></h2></div></div>
          <div className="category-grid">
            {categories.map(([title,image,category])=><Link href={`/search?category=${encodeURIComponent(category)}`} className="category-card" key={title}><img src={image} alt={title}/><div/><h3>{title}</h3><span><ArrowRight size={16}/></span></Link>)}
          </div>
        </div>
      </section>

      <section className="amenity-section">
        <div className="elite-container amenity-layout">
          <div><p className="section-kicker">Life, elevated</p><h2>A world of thoughtful<br/><em>experiences.</em></h2><p className="amenity-intro">Every detail is designed to bring nature, wellness and community into your everyday life.</p></div>
          <div className="amenity-list">
            {["Infinity Swimming Pool","Private Clubhouse","Wellness & Yoga Studio","Landscaped Gardens","Children’s Play Zone","Sports & Fitness","Co-working Lounge","EV Charging"].map((item,index)=><div key={item}><span>{String(index+1).padStart(2,"0")}</span><strong>{item}</strong></div>)}
          </div>
        </div>
      </section>

      <section className="location-section">
        <div className="elite-container">
          <div className="section-heading compact"><div><p className="section-kicker">Popular destinations</p><h2>Live where opportunity<br/><em>meets inspiration.</em></h2></div></div>
          <div className="location-grid">
            {locations.map(([cityName,image])=><Link href={`/search?city=${encodeURIComponent(cityName)}`} className="location-card" key={cityName}><img src={image} alt={cityName}/><div/><span>{cityName}</span><ArrowRight size={18}/></Link>)}
          </div>
        </div>
      </section>

      <section className="final-cta">
        <div><p className="section-kicker">Begin your search</p><h2>Your Next Chapter Starts<br/>With the <em>Right Address.</em></h2></div>
        <div className="cta-actions"><Link href="/search" className="gold-button">Explore properties</Link><Link href="/post-property" className="light-button">List your property</Link><Link href="/contact" className="text-button">Contact our team <ArrowRight size={16}/></Link></div>
      </section>

      <footer className="elite-footer">
        <div className="elite-container footer-grid">
          <div><Link href="/" className="elite-logo footer-logo"><span className="logo-mark"><span>EH</span></span><span className="logo-copy"><strong>ESTATEHUB</strong><small>ELITE</small></span></Link><p>Exceptional properties, thoughtfully curated across India.</p></div>
          <div><strong>Discover</strong><Link href="/search?transactionType=SALE">Buy</Link><Link href="/search?transactionType=RENT">Rent</Link><Link href="/search?category=Office+Space">Commercial</Link><Link href="#projects">New Projects</Link></div>
          <div><strong>Company</strong><Link href="/dashboard">Dashboard</Link><Link href="/post-property">List Property</Link><Link href="/login">Login</Link><Link href="/register">Create account</Link></div>
          <div><strong>Contact</strong><Link href="/contact">Send us a message</Link><span>We’ll follow up using your preferred contact details.</span></div>
        </div>
        <div className="elite-container footer-bottom"><span>© 2026 EstateHub Elite</span><div><Link href="/privacy">Privacy</Link><Link href="/terms">Terms</Link></div></div>
      </footer>
    </main>
  );
}
