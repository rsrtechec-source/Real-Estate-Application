"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Building2, Heart, LayoutDashboard, ListChecks, LogOut, MessageSquare, User } from "lucide-react";
import { apiFetch, logout } from "@/lib/api";

type UserSummary = { id: string; name: string; email: string; phone?: string | null; role: string };
type Property = { id: string; slug: string; title: string; status: string; locality: string; city: string; viewCount: number; price: number; featured?: boolean; images: string[] };
type Enquiry = { id: string; name: string; message: string; status: string; createdAt: string; property: { title: string }; activities?: { id: string; action: string; note?: string | null; createdAt: string }[] };
type Visit = { id: string; date: string; timeSlot: string; status: string; property: { title: string; slug: string } };
type NotificationItem = { id: string; title: string; body: string; read: boolean; createdAt: string };
type Profile = { name: string; email: string; phone?: string | null; role: string; emailVerified: boolean; profile?: { bio?: string | null; address?: string | null } | null };
type AdminMetrics = {
  customers: number; properties: number; publishedProperties: number; pendingProperties: number;
  soldProperties: number; rentedProperties: number; newEnquiries: number; activeEnquiries: number;
  pendingVisits: number; scheduledVisits: number;
};
type AdminUser = { id: string; name: string; email: string; role: string; suspended: boolean };
type ContactMessage = { id: string; name: string; email: string; subject?: string | null; message: string; status: string; createdAt: string };
type Tab = "Overview" | "Listings" | "Saved" | "Enquiries" | "Visits" | "Notifications" | "Profile" | "Approvals" | "Leads" | "Users" | "Contact messages";

async function getApiData<T>(path: string): Promise<T> {
  const response = await apiFetch(path);
  const result = await response.json() as { data?: T; error?: string };
  if (!response.ok) throw new Error(result.error ?? "Unable to load account data.");
  return result.data as T;
}

function isAdmin(role: string): boolean {
  return role === "ADMIN" || role === "SUPER_ADMIN";
}

function dateLabel(value: string): string {
  return new Date(value).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export default function Dashboard() {
  const router = useRouter();
  const [user, setUser] = useState<UserSummary | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [metrics, setMetrics] = useState<AdminMetrics | null>(null);
  const [properties, setProperties] = useState<Property[]>([]);
  const [pendingProperties, setPendingProperties] = useState<Property[]>([]);
  const [favourites, setFavourites] = useState<Property[]>([]);
  const [enquiries, setEnquiries] = useState<Enquiry[]>([]);
  const [adminEnquiries, setAdminEnquiries] = useState<Enquiry[]>([]);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [contactMessages, setContactMessages] = useState<ContactMessage[]>([]);
  const [activeTab, setActiveTab] = useState<Tab>("Overview");
  const [loadedVersion, setLoadedVersion] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [reloadVersion, setReloadVersion] = useState(0);

  useEffect(() => {
    let active = true;
    const storedUser = window.localStorage.getItem("estatezen_user");
    if (!window.localStorage.getItem("estatezen_token") || !storedUser) {
      router.replace("/login");
      return () => { active = false; };
    }

    let currentUser: UserSummary;
    try {
      currentUser = JSON.parse(storedUser) as UserSummary;
    } catch {
      window.localStorage.removeItem("estatezen_user");
      window.localStorage.removeItem("estatezen_token");
      router.replace("/login");
      return () => { active = false; };
    }
    async function loadAccount(): Promise<void> {
      try {
        const admin = isAdmin(currentUser.role);
        const [profileData, favouriteData, enquiryData, visitData, notificationData] = await Promise.all([
          getApiData<Profile>("/api/profile"),
          getApiData<Property[]>("/api/favourites"),
          getApiData<Enquiry[]>("/api/enquiries/my"),
          getApiData<Visit[]>("/api/visits/my"),
          getApiData<NotificationItem[]>("/api/notifications"),
        ]);
        if (!active) return;
        setError("");
        setUser({
          id: currentUser.id,
          name: profileData.name,
          email: profileData.email,
          phone: profileData.phone,
          role: profileData.role,
        });
        setProfile(profileData);
        setFavourites(favouriteData);
        setEnquiries(enquiryData);
        setVisits(visitData);
        setNotifications(notificationData);

        if (admin) {
          const [adminData, propertyData, leadData, visitAdminData, userData, contactData] = await Promise.all([
            getApiData<AdminMetrics>("/api/admin/dashboard"),
            getApiData<{ items: Property[] }>("/api/admin/properties?status=PENDING_APPROVAL"),
            getApiData<{ items: Enquiry[] }>("/api/admin/enquiries"),
            getApiData<Visit[]>("/api/visits"),
            getApiData<{ items: AdminUser[] }>("/api/admin/users"),
            getApiData<{ items: ContactMessage[] }>("/api/admin/contact-messages"),
          ]);
          if (!active) return;
          setMetrics(adminData);
          setPendingProperties(propertyData.items);
          setAdminEnquiries(leadData.items);
          setVisits(visitAdminData);
          setUsers(userData.items);
          setContactMessages(contactData.items);
        } else {
          const listingData = currentUser.role === "OWNER" || currentUser.role === "AGENT"
            ? await getApiData<Property[]>("/api/properties/mine")
            : [];
          if (!active) return;
          setProperties(listingData);
        }
      } catch (caught) {
        if (active) setError(caught instanceof Error ? caught.message : "Unable to load your dashboard.");
      } finally {
        if (active) setLoadedVersion(reloadVersion);
      }
    }

    void loadAccount();
    return () => { active = false; };
  }, [router, reloadVersion]);
  const loading = loadedVersion !== reloadVersion;

  const tabs = useMemo<Tab[]>(() => {
    if (!user) return ["Overview"];
    if (isAdmin(user.role)) return ["Overview", "Approvals", "Leads", "Visits", "Users", "Contact messages", "Profile"];
    const base: Tab[] = ["Overview", "Saved", "Enquiries", "Visits", "Notifications", "Profile"];
    if (user.role === "OWNER" || user.role === "AGENT") base.splice(1, 0, "Listings");
    return base;
  }, [user]);

  const stats = useMemo(() => {
    if (user && isAdmin(user.role) && metrics) {
      return [
        ["Customers", metrics.customers],
        ["Properties", metrics.properties],
        ["Published", metrics.publishedProperties],
        ["Pending approval", metrics.pendingProperties],
        ["Active enquiries", metrics.activeEnquiries],
        ["New enquiries", metrics.newEnquiries],
        ["Visit requests", metrics.pendingVisits],
        ["Scheduled visits", metrics.scheduledVisits],
      ];
    }
    const owner = user?.role === "OWNER" || user?.role === "AGENT";
    return owner
      ? [
          ["Your listings", properties.length],
          ["Published listings", properties.filter((property) => property.status === "PUBLISHED").length],
          ["Saved properties", favourites.length],
          ["Property views", properties.reduce((sum, property) => sum + property.viewCount, 0)],
        ]
      : [
          ["Saved properties", favourites.length],
          ["Enquiries", enquiries.length],
          ["Scheduled visits", visits.filter((visit) => ["APPROVED", "SCHEDULED"].includes(visit.status)).length],
          ["Unread notifications", notifications.filter((notification) => !notification.read).length],
        ];
  }, [user, metrics, properties, favourites, enquiries, visits, notifications]);

  async function mutate(path: string, method: string, body?: unknown): Promise<boolean> {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await apiFetch(path, {
        method,
        ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
      });
      const result = await response.json() as { data?: unknown; error?: string };
      if (!response.ok) throw new Error(result.error ?? "The operation could not be completed.");
      setMessage("Changes saved.");
      setReloadVersion((version) => version + 1);
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The operation could not be completed.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function signOut(): Promise<void> {
    try {
      await logout();
    } catch {
      setError("The server could not confirm logout. Your local session has been cleared.");
    } finally {
      router.replace("/");
    }
  }

  async function saveProfile(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await mutate("/api/profile", "PUT", {
      name: form.get("name"),
      phone: form.get("phone") || null,
      bio: form.get("bio") || null,
      address: form.get("address") || null,
    });
  }

  async function changePassword(event: React.FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const newPassword = String(form.get("newPassword") ?? "");
    if (newPassword !== form.get("confirmPassword")) {
      setError("New passwords do not match.");
      return;
    }
    const changed = await mutate("/api/auth/change-password", "POST", {
      currentPassword: form.get("currentPassword"),
      newPassword,
    });
    if (changed) formElement.reset();
  }

  if (loading) return <main className="grid min-h-screen place-items-center">Loading account...</main>;
  if (!user) return <main className="grid min-h-screen place-items-center">Redirecting to sign in...</main>;

  return (
    <main className="min-h-screen bg-[#f4f7fa]">
      <header className="bg-white nav-shadow">
        <div className="container flex h-20 items-center justify-between">
          <Link href="/" className="flex items-center gap-2">
            <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#087f5b] text-white"><Building2/></span>
            <span className="text-xl font-bold">EstateHub Elite</span>
          </Link>
          <div className="flex items-center gap-4">
            <span className="hidden text-sm font-semibold text-slate-600 sm:inline">{user.name} · {user.role.replaceAll("_", " ")}</span>
            <button type="button" onClick={()=>void signOut()} className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold"><LogOut size={16}/>Logout</button>
          </div>
        </div>
      </header>
      <div className="container grid gap-6 py-8 lg:grid-cols-[230px_1fr]">
        <aside className="h-fit rounded-xl bg-white p-4 card-shadow">
          <nav className="space-y-1" aria-label="Dashboard navigation">
            {tabs.map((tab) => {
              const Icon = tab === "Overview" ? LayoutDashboard : tab === "Saved" ? Heart : tab === "Enquiries" || tab === "Leads" ? MessageSquare : tab === "Profile" ? User : ListChecks;
              return <button key={tab} type="button" onClick={()=>setActiveTab(tab)} aria-current={activeTab===tab?"page":undefined} className={`flex h-11 w-full items-center gap-3 rounded-lg px-3 text-left font-semibold ${activeTab===tab?"bg-emerald-50 text-[#087f5b]":"text-slate-700 hover:bg-slate-50"}`}><Icon size={18}/>{tab}</button>;
            })}
          </nav>
        </aside>
        <section>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div><h1 className="text-3xl font-bold">{activeTab==="Overview"?`Good day, ${user.name}`:activeTab}</h1><p className="mt-2 text-slate-500">{isAdmin(user.role)?"Manage EstateHub operations and review live activity.":"Manage your EstateHub account and property activity."}</p></div>
            {(user.role==="OWNER"||user.role==="AGENT")&&<Link href="/post-property" className="rounded-lg bg-[#087f5b] px-4 py-3 text-sm font-bold text-white">Post a property</Link>}
          </div>
          {error&&<p role="alert" className="mt-5 rounded-lg bg-red-50 p-4 text-sm text-red-700">{error}</p>}
          {message&&<p role="status" className="mt-5 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-800">{message}</p>}

          {activeTab==="Overview"&&<>
            <div className="mt-7 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {stats.map(([title,value])=><div key={title} className="rounded-xl border bg-white p-5 card-shadow"><p className="text-sm text-slate-500">{title}</p><p className="mt-2 text-3xl font-bold">{value}</p></div>)}
            </div>
            <div className="mt-6 rounded-xl border bg-white p-6 card-shadow">
              <h2 className="font-bold">Recent activity</h2>
              <div className="mt-4 space-y-3">
                {notifications.slice(0,5).map((notification)=><p key={notification.id} className="rounded-lg bg-slate-50 p-4 text-sm"><strong>{notification.title}</strong><span className="block mt-1 text-slate-600">{notification.body}</span><span className="mt-2 block text-xs text-slate-400">{dateLabel(notification.createdAt)}</span></p>)}
                {!notifications.length&&<p className="rounded-lg bg-slate-50 p-5 text-sm text-slate-500">No recent activity yet.</p>}
              </div>
            </div>
          </>}

          {activeTab==="Listings"&&<div className="mt-6 space-y-3">{properties.map((property)=><article key={property.id} className="rounded-xl border bg-white p-5 card-shadow"><div className="flex flex-wrap items-center justify-between gap-3"><div><Link href={`/property/${property.slug}`} className="font-bold hover:text-[#087f5b]">{property.title}</Link><p className="mt-1 text-sm text-slate-500">{property.locality}, {property.city} · {property.viewCount} views</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold">{property.status.replaceAll("_"," ")}</span></div></article>)}{!properties.length&&<p className="rounded-xl bg-white p-6 text-slate-600">You have not submitted any property listings yet.</p>}</div>}

          {activeTab==="Saved"&&<div className="mt-6 grid gap-4 md:grid-cols-2">{favourites.map((property)=><article key={property.id} className="rounded-xl border bg-white p-5 card-shadow"><Link href={`/property/${property.slug}`} className="font-bold">{property.title}</Link><p className="mt-2 text-sm text-slate-500">{property.locality}, {property.city}</p><button disabled={busy} onClick={()=>void mutate(`/api/favourites/${property.id}`,"DELETE")} className="mt-4 text-sm font-semibold text-rose-700">Remove from saved</button></article>)}{!favourites.length&&<p className="rounded-xl bg-white p-6 text-slate-600">Saved properties will appear here.</p>}</div>}

          {(activeTab==="Enquiries"||activeTab==="Leads")&&<div className="mt-6 space-y-3">{(activeTab==="Leads"?adminEnquiries:enquiries).map((enquiry)=><article key={enquiry.id} className="rounded-xl border bg-white p-5 card-shadow"><div className="flex flex-wrap justify-between gap-3"><div><h2 className="font-bold">{enquiry.property.title}</h2><p className="mt-1 text-sm text-slate-500">{enquiry.name} · {dateLabel(enquiry.createdAt)}</p><p className="mt-3 text-sm">{enquiry.message}</p></div><span className="h-fit rounded-full bg-slate-100 px-3 py-1 text-xs font-bold">{enquiry.status.replaceAll("_"," ")}</span></div>{activeTab==="Leads"&&<select aria-label={`Update status for ${enquiry.property.title}`} defaultValue={enquiry.status} disabled={busy} onChange={(event)=>void mutate(`/api/admin/enquiries/${enquiry.id}/status`,"PATCH",{status:event.target.value})} className="mt-4 h-10 rounded-lg border px-3"><option value="NEW">New</option><option value="CONTACTED">Contacted</option><option value="FOLLOW_UP_REQUIRED">Follow-up required</option><option value="INTERESTED">Interested</option><option value="VISIT_SCHEDULED">Visit scheduled</option><option value="CONVERTED">Converted</option><option value="CLOSED">Closed</option><option value="REJECTED">Rejected</option></select>}</article>)}{!(activeTab==="Leads"?adminEnquiries:enquiries).length&&<p className="rounded-xl bg-white p-6 text-slate-600">No enquiries to display.</p>}</div>}

          {activeTab==="Visits"&&<div className="mt-6 space-y-3">{visits.map((visit)=><article key={visit.id} className="rounded-xl border bg-white p-5 card-shadow"><div className="flex flex-wrap items-center justify-between gap-3"><div><Link href={`/property/${visit.property.slug}`} className="font-bold">{visit.property.title}</Link><p className="mt-1 text-sm text-slate-500">{dateLabel(visit.date)} · {visit.timeSlot}</p></div>{isAdmin(user.role)?<select aria-label={`Update visit for ${visit.property.title}`} defaultValue={visit.status} disabled={busy} onChange={(event)=>void mutate(`/api/admin/visits/${visit.id}`,"PATCH",{status:event.target.value})} className="h-10 rounded-lg border px-3"><option value="REQUESTED">Pending</option><option value="APPROVED">Approved</option><option value="SCHEDULED">Scheduled</option><option value="COMPLETED">Completed</option><option value="REJECTED">Rejected</option><option value="CANCELLED">Cancelled</option></select>:<><span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold">{visit.status}</span>{!["COMPLETED","CANCELLED","REJECTED"].includes(visit.status)&&<button disabled={busy} onClick={()=>void mutate(`/api/visits/${visit.id}`,"DELETE")} className="text-sm font-semibold text-rose-700">Cancel</button>}</>}</div></article>)}{!visits.length&&<p className="rounded-xl bg-white p-6 text-slate-600">No visit requests yet.</p>}</div>}

          {activeTab==="Approvals"&&<div className="mt-6 space-y-3">{pendingProperties.map((property)=><article key={property.id} className="rounded-xl border bg-white p-5 card-shadow"><div className="flex flex-wrap items-center justify-between gap-3"><div><Link href={`/property/${property.slug}`} className="font-bold">{property.title}</Link><p className="mt-1 text-sm text-slate-500">{property.locality}, {property.city}</p></div><div className="flex flex-wrap gap-2"><button disabled={busy} onClick={()=>void mutate(`/api/admin/properties/${property.id}/featured`,"PATCH",{featured:!property.featured})} className="rounded-lg border px-3 py-2 text-sm font-semibold">{property.featured?"Unfeature":"Feature"}</button><button disabled={busy} onClick={()=>void mutate(`/api/admin/properties/${property.id}/status`,"PATCH",{status:"PUBLISHED"})} className="rounded-lg bg-[#087f5b] px-3 py-2 text-sm font-bold text-white">Approve & publish</button><button disabled={busy} onClick={()=>void mutate(`/api/admin/properties/${property.id}/status`,"PATCH",{status:"REJECTED"})} className="rounded-lg border border-rose-200 px-3 py-2 text-sm font-semibold text-rose-700">Reject</button></div></div></article>)}{!pendingProperties.length&&<p className="rounded-xl bg-white p-6 text-slate-600">There are no properties awaiting approval.</p>}</div>}

          {activeTab==="Users"&&<div className="mt-6 space-y-3">{users.map((account)=><article key={account.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-5 card-shadow"><div><p className="font-bold">{account.name}</p><p className="text-sm text-slate-500">{account.email} · {account.role}</p></div><button disabled={busy||account.role==="SUPER_ADMIN"} onClick={()=>void mutate(`/api/admin/users/${account.id}/status`,"PATCH",{suspended:!account.suspended})} className="rounded-lg border px-3 py-2 text-sm font-semibold disabled:opacity-40">{account.suspended?"Reactivate":"Suspend"}</button></article>)}</div>}

          {activeTab==="Contact messages"&&<div className="mt-6 space-y-3">{contactMessages.map((contact)=><article key={contact.id} className="rounded-xl border bg-white p-5 card-shadow"><div className="flex flex-wrap justify-between gap-3"><div><h2 className="font-bold">{contact.subject||"Contact request"}</h2><p className="text-sm text-slate-500">{contact.name} · {contact.email} · {dateLabel(contact.createdAt)}</p><p className="mt-3 text-sm">{contact.message}</p></div><select aria-label={`Update contact message from ${contact.name}`} defaultValue={contact.status} disabled={busy} onChange={(event)=>void mutate(`/api/admin/contact-messages/${contact.id}/status`,"PATCH",{status:event.target.value})} className="h-10 rounded-lg border px-3"><option>NEW</option><option>CONTACTED</option><option>RESOLVED</option><option>CLOSED</option></select></div></article>)}</div>}

          {activeTab==="Notifications"&&<div className="mt-6 space-y-3">{notifications.map((notification)=><article key={notification.id} className={`rounded-xl border bg-white p-5 card-shadow ${notification.read?"opacity-70":""}`}><div className="flex items-start justify-between gap-3"><div><h2 className="font-bold">{notification.title}</h2><p className="mt-1 text-sm text-slate-600">{notification.body}</p><p className="mt-2 text-xs text-slate-400">{dateLabel(notification.createdAt)}</p></div>{!notification.read&&<button disabled={busy} onClick={()=>void mutate(`/api/notifications/${notification.id}/read`,"PATCH",{})} className="text-sm font-semibold text-[#087f5b]">Mark read</button>}</div></article>)}{!notifications.length&&<p className="rounded-xl bg-white p-6 text-slate-600">You have no notifications.</p>}</div>}

          {activeTab==="Profile"&&<div className="mt-6 grid gap-6 xl:grid-cols-2">
            <form onSubmit={saveProfile} className="rounded-xl border bg-white p-6 card-shadow"><h2 className="text-lg font-bold">Profile details</h2><p className="mt-1 text-sm text-slate-500">Email verification: {profile?.emailVerified?"Verified":"Not verified"}</p><label className="mt-5 block text-sm font-semibold">Full name<input name="name" required minLength={2} defaultValue={profile?.name} className="mt-2 h-11 w-full rounded-lg border px-3"/></label><label className="mt-4 block text-sm font-semibold">Email<input disabled value={profile?.email??""} className="mt-2 h-11 w-full rounded-lg border bg-slate-50 px-3"/></label><label className="mt-4 block text-sm font-semibold">Phone<input name="phone" defaultValue={profile?.phone??""} className="mt-2 h-11 w-full rounded-lg border px-3"/></label><label className="mt-4 block text-sm font-semibold">Address<textarea name="address" defaultValue={profile?.profile?.address??""} className="mt-2 min-h-20 w-full rounded-lg border p-3"/></label><label className="mt-4 block text-sm font-semibold">About you<textarea name="bio" defaultValue={profile?.profile?.bio??""} className="mt-2 min-h-24 w-full rounded-lg border p-3"/></label><button disabled={busy} className="mt-5 rounded-lg bg-[#087f5b] px-5 py-3 font-bold text-white disabled:opacity-60">Save profile</button></form>
            <form onSubmit={changePassword} className="h-fit rounded-xl border bg-white p-6 card-shadow"><h2 className="text-lg font-bold">Change password</h2><label className="mt-5 block text-sm font-semibold">Current password<input name="currentPassword" type="password" autoComplete="current-password" required className="mt-2 h-11 w-full rounded-lg border px-3"/></label><label className="mt-4 block text-sm font-semibold">New password<input name="newPassword" type="password" autoComplete="new-password" minLength={12} required className="mt-2 h-11 w-full rounded-lg border px-3"/></label><label className="mt-4 block text-sm font-semibold">Confirm new password<input name="confirmPassword" type="password" autoComplete="new-password" minLength={12} required className="mt-2 h-11 w-full rounded-lg border px-3"/></label><button disabled={busy} className="mt-5 rounded-lg bg-[#171815] px-5 py-3 font-bold text-white disabled:opacity-60">Update password</button></form>
          </div>}
        </section>
      </div>
    </main>
  );
}
