import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { Boxes, LayoutDashboard, ArrowLeftRight, ChartNoAxesCombined, UsersRound, Menu, LogOut, Warehouse, X } from 'lucide-react'
import { isConfigured, supabase } from './lib/supabase'
import { roleLabel, type Profile } from './lib/types'
import { can, type Capability } from './lib/permissions'
import Login from './pages/Login'
import Dashboard from './pages/Dashboard'
import Products from './pages/Products'
import Transactions from './pages/Transactions'
import Users from './pages/Users'
import KpiReport from './pages/KpiReport'

type Tab = 'dashboard' | 'products' | 'transactions' | 'kpi' | 'users'
interface NavItem { key: Tab; label: string; icon: typeof LayoutDashboard; capability?: Capability }
interface NavGroup { title: string; items: NavItem[] }
const NAV_GROUPS: NavGroup[] = [
 { title:'ภาพรวม', items:[{key:'dashboard',label:'แดชบอร์ด',icon:LayoutDashboard}]},
 { title:'คลังพัสดุ', items:[{key:'products',label:'สินค้า / สต็อก',icon:Boxes},{key:'transactions',label:'ประวัติการเคลื่อนไหว',icon:ArrowLeftRight}]},
 { title:'รายงานผู้บริหาร', items:[{key:'kpi',label:'สรุปรายงาน KPI',icon:ChartNoAxesCombined,capability:'kpi.view'}]},
 { title:'การจัดการ', items:[{key:'users',label:'ผู้ใช้งาน',icon:UsersRound,capability:'user.manage'}]},
]
export default function App(){
 const [session,setSession]=useState<Session|null|undefined>(undefined)
 const [profile,setProfile]=useState<Profile|null>(null)
 const [profileLoading,setProfileLoading]=useState(false)
 const [tab,setTab]=useState<Tab>('dashboard')
 const [sidebarOpen,setSidebarOpen]=useState(false)
 useEffect(()=>{
  if(!isConfigured)return
  const t=setTimeout(()=>setSession(prev=>prev===undefined?null:prev),6000)
  supabase.auth.getSession().then(({data})=>{clearTimeout(t);setSession(data.session)}).catch(()=>{clearTimeout(t);setSession(null)})
  const {data:sub}=supabase.auth.onAuthStateChange((_event,s)=>setSession(s))
  return()=>{clearTimeout(t);sub.subscription.unsubscribe()}
 },[])
 const uid=session?.user.id
 useEffect(()=>{
  if(!uid){setProfile(null);return}
  let cancel=false;setProfileLoading(true)
  const load=async(attempt:number)=>{
   const {data}=await supabase.from('profiles').select('*').eq('user_id',uid).maybeSingle()
   if(cancel)return
   if(!data&&attempt<3){setTimeout(()=>load(attempt+1),800);return}
   setProfile((data as Profile|null)??null);setProfileLoading(false)
  }
  load(0);return()=>{cancel=true}
 },[uid])
 useEffect(()=>{
  if(tab==='users'&&!can(profile?.role,'user.manage'))setTab('dashboard')
  if(tab==='kpi'&&!can(profile?.role,'kpi.view'))setTab('dashboard')
 },[tab,profile?.role])
 if(!isConfigured)return <div className="center-page"><div className="card setup-card"><h1>ยังไม่ได้ตั้งค่าฐานข้อมูล</h1><p>ตั้งค่า Supabase ในไฟล์ webapp/.env แล้ว Build ใหม่</p><code>VITE_SUPABASE_URL=...</code><code>VITE_SUPABASE_ANON_KEY=...</code></div></div>
 if(session===undefined)return <div className="center-page"><div className="loading-card"><span className="brand-mark"><Warehouse size={24}/></span><p>กำลังเชื่อมต่อระบบคลัง...</p></div></div>
 if(!session)return <Login/>
 if(profileLoading&&!profile)return <div className="center-page">กำลังตรวจสอบสิทธิ์...</div>
 if(!profile||profile.role==='pending')return <div className="center-page"><div className="card setup-card"><h1>บัญชียังไม่ได้รับอนุมัติ</h1><p>บัญชี <strong>{session.user.email}</strong> รอผู้ดูแลคลังอนุมัติก่อนใช้งาน</p><button className="btn" onClick={()=>supabase.auth.signOut()}><LogOut size={16}/> ออกจากระบบ</button></div></div>
 const role=profile.role
 const visibleGroups=NAV_GROUPS.map(g=>({...g,items:g.items.filter(it=>!it.capability||can(role,it.capability))})).filter(g=>g.items.length>0)
 const go=(key:Tab)=>{setTab(key);setSidebarOpen(false)}
 return <div className="app-shell">
  <header className="topbar">
   <button className="icon-btn hamburger" onClick={()=>setSidebarOpen(v=>!v)} aria-label="เปิด/ปิดเมนู">{sidebarOpen?<X size={22}/>:<Menu size={22}/>}</button>
   <div className="brand"><span className="brand-mark"><Warehouse size={22}/><span>STOCK</span></span><span className="brand-name">ระบบคลังพัสดุโรงงาน</span></div>
   <div className="userbox"><span className="user-name">{profile.full_name||session.user.email}</span><span className={`badge badge-${profile.role}`}>{roleLabel[profile.role]}</span><button className="btn btn-ghost btn-sm" onClick={()=>supabase.auth.signOut()}><LogOut size={15}/> ออกจากระบบ</button></div>
  </header>
  <aside className={`sidebar ${sidebarOpen?'open':''}`}>
   <div className="sidebar-brand"><span className="brand-mark"><Warehouse size={22}/><span>STOCK</span></span><span className="brand-name">ระบบคลังพัสดุโรงงาน</span></div>
   <nav className="sidebar-nav">{visibleGroups.map(g=><div className="nav-group" key={g.title}><div className="nav-group-title">{g.title}</div>{g.items.map(it=>{const Icon=it.icon;return <button key={it.key} className={`nav-item ${tab===it.key?'active':''}`} onClick={()=>go(it.key)}><span className="nav-icon"><Icon size={19} strokeWidth={2}/></span><span className="nav-label">{it.label}</span></button>})}</div>)}</nav>
   <div className="sidebar-foot"><div className="sidebar-user"><div className="sidebar-user-name">{profile.full_name||session.user.email}</div><span className={`badge badge-${profile.role}`}>{roleLabel[profile.role]}</span></div><button className="btn btn-ghost btn-sm btn-block" onClick={()=>supabase.auth.signOut()}><LogOut size={16}/> ออกจากระบบ</button></div>
  </aside>
  {sidebarOpen&&<div className="sidebar-backdrop" onClick={()=>setSidebarOpen(false)}/>}
  <main className="main">
   {tab==='dashboard'&&<Dashboard onOpenProducts={()=>go('products')}/>}
   {tab==='products'&&<Products role={profile.role}/>}
   {tab==='transactions'&&<Transactions/>}
   {tab==='kpi'&&can(role,'kpi.view')&&<KpiReport/>}
   {tab==='users'&&can(role,'user.manage')&&<Users currentUserId={profile.user_id}/>}
  </main>
 </div>
}
