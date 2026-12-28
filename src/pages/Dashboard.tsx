import { useEffect, useMemo, useState } from 'react'
import { Boxes, PackageCheck, Wallet, AlertTriangle, ArrowLeftRight, ArrowDownToLine, TrendingUp, ShieldCheck, RefreshCw, ChevronRight } from 'lucide-react'
import { fetchAllProducts, fetchAllTxStats } from '../lib/data'
import { formatMoney, formatNumber, type Product } from '../lib/types'
interface Props { onOpenProducts: () => void }
function StatCard({icon:Icon,label,value,tone,note}:{icon:typeof Boxes;label:string;value:string;tone:string;note?:string}){return <div className={`stat stat-modern tone-${tone}`}><span className="stat-icon"><Icon size={21}/></span><span className="stat-label">{label}</span><strong>{value}</strong>{note&&<span className="stat-note">{note}</span>}</div>}
export default function Dashboard({ onOpenProducts }: Props) {
 const [products,setProducts]=useState<Product[]>([])
 const [txStats,setTxStats]=useState({count:0,inQty:0,outQty:0,inValue:0})
 const [loading,setLoading]=useState(true);const [error,setError]=useState('')
 const load=async()=>{setLoading(true);setError('');const[p,t]=await Promise.all([fetchAllProducts(),fetchAllTxStats()]);if(p.error||t.error)setError(p.error||t.error||'โหลดข้อมูลไม่สำเร็จ');else{setProducts(p.data);let inQty=0,outQty=0,inValue=0;for(const row of t.data){if(row.tx_type==='IN'){inQty+=Number(row.qty_change);inValue+=Number(row.total_value)}else outQty+=Math.abs(Number(row.qty_change))}setTxStats({count:t.data.length,inQty,outQty,inValue})}setLoading(false)}
 useEffect(()=>{load()},[])
 const summary=useMemo(()=>{const totalQty=products.reduce((s,p)=>s+Number(p.quantity),0);const totalValue=products.reduce((s,p)=>s+Number(p.quantity)*Number(p.unit_price),0);const low=products.filter(p=>Number(p.quantity)<=Number(p.min_stock));const byCategory=new Map<string,{count:number;qty:number;value:number}>();for(const p of products){const key=p.category||'ไม่ระบุ';const cur=byCategory.get(key)??{count:0,qty:0,value:0};cur.count++;cur.qty+=Number(p.quantity);cur.value+=Number(p.quantity)*Number(p.unit_price);byCategory.set(key,cur)}const categories=[...byCategory.entries()].map(([name,v])=>({name,...v})).sort((a,b)=>b.value-a.value);return{totalQty,totalValue,low,categories}},[products])
 if(loading)return <div className="panel loading-panel"><RefreshCw size={20} className="spin"/> กำลังโหลดข้อมูลคลัง...</div>
 if(error)return <div className="alert alert-error">โหลดข้อมูลไม่สำเร็จ: {error}</div>
 return <div className="stack">
  <div className="section-head dashboard-heading"><div><div className="eyebrow">STOCK CONTROL CENTER</div><h2>ภาพรวมคลังพัสดุ</h2><p className="muted small">สรุปสถานะสินค้าและความเคลื่อนไหวล่าสุด</p></div><button className="btn" onClick={load}><RefreshCw size={16}/> รีเฟรชข้อมูล</button></div>
  <div className="status-legend"><span><i className="dot dot-green"/> สต็อกปกติ</span><span><i className="dot dot-amber"/> ใกล้ / ถึงขั้นต่ำ</span><span><i className="dot dot-red"/> ต่ำกว่าขั้นต่ำ / ต้องตรวจสอบ</span><span><i className="dot dot-blue"/> มูลค่าและข้อมูลทั่วไป</span></div>
  <div className="stat-grid">
   <StatCard icon={Boxes} label="รหัสสินค้าทั้งหมด" value={formatNumber(products.length)} tone="blue" note="รายการสินค้าในระบบ"/>
   <StatCard icon={PackageCheck} label="จำนวนคงเหลือรวม" value={formatNumber(summary.totalQty)} tone="green" note="หน่วยสินค้าทั้งคลัง"/>
   <StatCard icon={Wallet} label="มูลค่าสต็อกรวม" value={formatMoney(summary.totalValue)} tone="violet" note="บาท · มูลค่าคงเหลือ"/>
   <StatCard icon={AlertTriangle} label="สต็อกต่ำ / ถึงขั้นต่ำ" value={formatNumber(summary.low.length)} tone={summary.low.length?'red':'green'} note={summary.low.length?'ต้องติดตามและวางแผนเติม':'ไม่พบรายการเสี่ยง'}/>
   <StatCard icon={ArrowLeftRight} label="ธุรกรรมทั้งหมด" value={formatNumber(txStats.count)} tone="slate" note="ประวัติรับเข้าและเบิกออก"/>
   <StatCard icon={ArrowDownToLine} label="รับเข้า / เบิกออก" value={`${formatNumber(txStats.inQty)} / ${formatNumber(txStats.outQty)}`} tone="teal" note="หน่วย · รับเข้า / เบิกออก"/>
   <StatCard icon={TrendingUp} label="มูลค่ารับเข้ารวม" value={formatMoney(txStats.inValue)} tone="green" note="บาท · รายการรับเข้าทั้งหมด"/>
  </div>
  <div className="panel">
   <div className="section-head"><h3><Boxes size={19}/> สรุปตามประเภทสินค้า</h3><span className="badge badge-info">{summary.categories.length} ประเภท</span></div>
   <div className="table-wrap"><table><thead><tr><th>ประเภทสินค้า</th><th className="num">จำนวนรหัส</th><th className="num">จำนวนคงเหลือ</th><th className="num">มูลค่าคงเหลือ (บาท)</th></tr></thead><tbody>{summary.categories.map(c=><tr key={c.name}><td>{c.name}</td><td className="num">{formatNumber(c.count)}</td><td className="num stock-good">{formatNumber(c.qty)}</td><td className="num value-high">{formatMoney(c.value)}</td></tr>)}</tbody><tfoot><tr><td>รวมทั้งหมด</td><td className="num">{formatNumber(products.length)}</td><td className="num">{formatNumber(summary.totalQty)}</td><td className="num">{formatMoney(summary.totalValue)}</td></tr></tfoot></table></div>
  </div>
  <div className="panel risk-panel">
   <div className="section-head"><h3><AlertTriangle size={19}/> รายการต่ำกว่าหรือเท่าสต็อกขั้นต่ำ <span className="badge badge-danger">{summary.low.length}</span></h3><button className="btn btn-primary" onClick={onOpenProducts}>จัดการสต็อก <ChevronRight size={16}/></button></div>
   {summary.low.length===0?<div className="empty-state"><ShieldCheck size={25}/><p>ยอดสต็อกทั้งหมดอยู่เหนือระดับขั้นต่ำ</p><span>ระบบไม่พบรายการที่ต้องเร่งเติม</span></div>:<div className="table-wrap"><table><thead><tr><th>รหัส</th><th>ชื่อสินค้า</th><th className="num">คงเหลือ</th><th className="num">ขั้นต่ำ</th><th>หน่วย</th><th>ที่เก็บ</th><th>สถานะ</th></tr></thead><tbody>{summary.low.slice(0,15).map(p=>{const q=Number(p.quantity),m=Number(p.min_stock),critical=q<m;return <tr key={p.id}><td className="mono">{p.code}</td><td>{p.name}</td><td className={`num ${critical?'stock-critical':'stock-low'}`}>{formatNumber(q)}</td><td className="num">{formatNumber(m)}</td><td>{p.unit}</td><td>{p.location}</td><td><span className={`stock-status ${critical?'status-critical':'status-low'}`}><i className="dot"/>{critical?'ต่ำกว่าขั้นต่ำ':'ถึงขั้นต่ำ'}</span></td></tr>})}</tbody></table></div>}
  </div>
 </div>
}
