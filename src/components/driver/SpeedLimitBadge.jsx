import { useEffect, useRef, useState } from "react";

const CACHE_MS = 300000;
const cache = new Map();
function limitAt(data, lat, lng, accuracy) {
  const scale = Math.cos(lat * Math.PI / 180);
  const candidates = [];
  for (const way of data || []) {
    const t = way.tags || {};
    if (!/^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link)$/.test(t.highway || "")) continue;
    const g = way.geometry || [];
    let distance = Infinity;
    for (let i = 1; i < g.length; i++) {
      const a = [(g[i-1].lon-lng)*scale*111320,(g[i-1].lat-lat)*111320];
      const b = [(g[i].lon-lng)*scale*111320,(g[i].lat-lat)*111320];
      const x=b[0]-a[0], y=b[1]-a[1];
      const f=Math.max(0,Math.min(1,-(a[0]*x+a[1]*y)/(x*x+y*y || 1)));
      distance=Math.min(distance,Math.hypot(a[0]+f*x,a[1]+f*y));
    }
    const raw = t.maxspeed;
    const limit = /^\d{1,3}$/.test(raw || "") && !Object.keys(t).some(k=>k.startsWith("maxspeed:") && /conditional|forward|backward|variable/.test(k)) && Number(raw)>0 && Number(raw)<=130 ? Number(raw) : null;
    candidates.push({distance,limit});
  }
  candidates.sort((a,b)=>a.distance-b.distance);
  const best=candidates[0];
  if (!best || best.distance>Math.min(25,accuracy+8) || best.limit===null) return null;
  if (candidates.some(c=>c.distance<=best.distance+Math.max(8,accuracy) && c.limit!==best.limit)) return null;
  return best.limit;
}
export default function SpeedLimitBadge({ position }) {
  const [tile,setTile]=useState(null);
  const [now,setNow]=useState(Date.now);
  const previousFix=useRef(null);
  const [estimatedSpeed,setEstimatedSpeed]=useState(null);
  const lat=position?.lat, lng=position?.lng;
  const valid=Number.isFinite(lat)&&Number.isFinite(lng)&&Math.abs(lat)<=90&&Math.abs(lng)<=180&&Number.isFinite(position?.accuracy)&&position.accuracy<=25&&now-position.timestamp<12000;
  const row=valid?Math.floor(lat*200):null, col=valid?Math.floor(lng*200):null;
  const key=row===null?null:row+":"+col;
  useEffect(()=>{const t=setInterval(()=>setNow(Date.now()),2000);return()=>clearInterval(t);},[]);
  useEffect(()=>{
    if (!valid) { previousFix.current=null; setEstimatedSpeed(null); return; }
    const p=previousFix.current;
    if(p?.timestamp===position.timestamp) return;
    previousFix.current=position;
    const dt=p?(position.timestamp-p.timestamp)/1000:0;
    if(!p||dt<0.5||dt>8){setEstimatedSpeed(null);return;}
    const meters=Math.hypot((lng-p.lng)*Math.cos(lat*Math.PI/180)*111320,(lat-p.lat)*111320);
    const uncertainty=Math.max(position.accuracy,p.accuracy);
    setEstimatedSpeed(meters>uncertainty*2?{value:Math.max(0,meters-uncertainty)/dt*3.6,timestamp:position.timestamp}:null);
  },[position,valid,lat,lng]);
  const refresh=Math.floor(now/30000);
  useEffect(()=>{
    if (!key) return;
    let cancelled=false;
    const endpoint=import.meta.env.VITE_SPEED_LIMIT_OVERPASS_URL || "https://overpass-api.de/api/interpreter";
    if (!endpoint) return;
    const saved=cache.get(key);
    if(saved && Date.now()-saved.at<CACHE_MS){setTile({key,...saved});return;}
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),10000);
    const query="[out:json][timeout:8];way[highway]("+(row/200-.001)+","+(col/200-.001)+","+((row+1)/200+.001)+","+((col+1)/200+.001)+");out tags geom;";
    fetch(endpoint,{method:"POST",body:new URLSearchParams({data:query}),signal:controller.signal})
      .then(r=>{if(!r.ok)throw Error("Unavailable");return r.json();})
      .then(d=>{if(d.remark||!Array.isArray(d.elements))return;const entry={at:Date.now(),ways:d.elements};if(cache.size>=30)cache.delete(cache.keys().next().value);cache.set(key,entry);if(!cancelled)setTile({key,...entry});})
      .catch(()=>{}).finally(()=>clearTimeout(timer));
    return()=>{cancelled=true;clearTimeout(timer);controller.abort();};
  },[key,row,col,refresh]);
  const limit=valid&&tile?.key===key&&now-tile.at<CACHE_MS?limitAt(tile.ways,lat,lng,position.accuracy):null;
  const speed=valid?(Number.isFinite(position.speed)&&position.speed>=0?position.speed*3.6:estimatedSpeed?.timestamp===position.timestamp?estimatedSpeed.value:null):null;
  const over=limit!==null&&speed!==null&&speed>limit;
  return <div aria-label={limit===null?"Limitation indisponible": "Limitation indicative "+limit+" km/h"+(over?", dépassement":"")} style={{flexShrink:0,pointerEvents:"none",background:over?"#991b1b":"#111319",color:over?"#fff":"#f8fafc",border:"2px solid "+(over?"#ef4444":"#69717e"),borderRadius:14,minWidth:54,padding:"5px 8px",textAlign:"center",lineHeight:1.1}}>
    <div style={{fontSize:10}}>MAX</div><strong style={{fontSize:24,fontVariantNumeric:"tabular-nums"}}>{limit??"—"}</strong><div style={{fontSize:10}}>km/h</div>
  </div>;
}
