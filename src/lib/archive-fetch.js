import {signupSendPhone,signupVerifyPhone,validateSignupPhone} from './phone-verification.functions';
import {LEGAL_VERSION} from './legal';
import {vtcRequest,contactRequest,publicVtcRequest} from './vtc.functions';
import {isLoadTestEmail} from './load-test';
import {supabase} from '@/integrations/supabase/client';
import {publishRefresh} from './live-refresh';
import {rememberRead,recallRead,queueSetting,flushSettings,clearOfflineData} from './offline-cache';
import {asksAssistant,ensureAssistantChoice,forgetAssistantChoice} from './assistant-consent';
import {isNetworkFailure} from './offline-queue';
import {storedSessionUser} from './offline-session';
const json=(d,status=200)=>new Response(JSON.stringify(d),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
let offlineWired=false;
const BACKGROUND_POSTS=/\/api\/drivers\/(location|online-time|push-token)$|\/push-token$/;
function wireOffline(){
 if(offlineWired||typeof window==='undefined')return;offlineWired=true;
 const flush=()=>flushSettings((i)=>vtcRequest({data:{path:i.path,method:i.method,body:i.body}}),isNetworkFailure).then(()=>publishRefresh(true)).catch(()=>{});
 window.addEventListener('online',flush);setTimeout(flush,3000);
 supabase.auth.onAuthStateChange((event)=>{if(event==='SIGNED_OUT'){clearOfflineData();forgetAssistantChoice();}});
}
const PUBLIC_PAGES=['/','/login','/signup','/recover-account','/contact','/privacy','/terms','/mentions-legales','/join'];
let redirecting=false;
function sessionExpired(){
 // A session still saved on the phone means the network failed, not the account: never leave the page.
 if(storedSessionUser())return new TypeError('offline');
 if(typeof window!=='undefined'&&!redirecting&&!PUBLIC_PAGES.includes(window.location.pathname)){redirecting=true;const back=window.location.pathname+window.location.search;window.location.href=`/login?expired=1&callbackUrl=${encodeURIComponent(back)}`;}
 return new Error('Votre session a expiré : reconnectez-vous');
}
// Random per-install key (no hardware identifier); the server stores only its hash for unpaid-balance restrictions.
function installKey(){
 try{let k=localStorage.getItem('sd-install-key');if(!/^[0-9a-f]{64}$/.test(k||'')){const b=crypto.getRandomValues(new Uint8Array(32));k=Array.from(b,(x)=>x.toString(16).padStart(2,'0')).join('');localStorage.setItem('sd-install-key',k);}return k;}catch{return undefined;}
}
async function loadTestSession(){try{const {data:{session}}=await supabase.auth.getSession();return isLoadTestEmail(session?.user?.email);}catch{return false;}}
export async function apiFetch(path,options={}) {
 if(!String(path).startsWith('/api/'))return fetch(path,options);
 wireOffline();
 const method=options.method||'GET';
 try {
  let body=options.body?JSON.parse(options.body):{};
  if(method==='POST'&&/^\/api\/(rides(\/card-checkout)?|riders\/me\/scheduled-requests)$/.test(String(path)))body={...body,deviceKey:installKey()};
  let data;
  if(path==='/api/auth/phone/send')data=await signupSendPhone({data:body});
  else if(path==='/api/auth/phone/verify')data=await signupVerifyPhone({data:body});
  else if(path==='/api/auth/signup'){
   const check = await publicVtcRequest({data:{path:'/api/public/signup-email-check',body:{email:body.email}}});
   if (!check.allowed) return json({error:'Les adresses e-mail jetables ne sont pas autorisées.',field:'email'},400);
   const phoneProof=await validateSignupPhone({data:{email:body.email,phone:body.phone,...(body.phoneVerificationId?{phoneVerificationId:body.phoneVerificationId}:{})}});
   const {data:result,error}=await supabase.auth.signUp({email:body.email,password:body.password,options:{emailRedirectTo:window.location.origin+'/login',data:{...phoneProof,name:body.name,username:body.username,role:body.role,consent:{termsVersion:LEGAL_VERSION,privacyVersion:LEGAL_VERSION,acceptedAt:new Date().toISOString()}}}});if(error)throw error;data={ok:true,needsConfirmation:!result.session};
  }else if(path==='/api/contact')data=await contactRequest({data:body});
  // Address search is a public map service: never tied to the session, so an expired token cannot break it.
  // Load-test accounts search through their signed-in session, where the server uses OpenStreetMap only.
  else if(path==='/api/public/app-version' || (String(path).startsWith('/api/geo/search') && !(await loadTestSession())))data=await publicVtcRequest({data:{path,body},signal:options.signal});
  // Scanning a driver's QR code works before signing up; the server only accepts a valid, unexpired code.
  else if(path==='/api/private-clients/scan')data=await publicVtcRequest({data:{path,body},signal:options.signal});
  else{
   // Without a session the request would be refused: send the user back to sign in with a clear message.
   const {data:{session}}=await supabase.auth.getSession().catch(()=>({data:{session:null}}));
   if(session&&asksAssistant(method,path))await ensureAssistantChoice((p,m,b={})=>vtcRequest({data:{path:p,method:m,body:b}}));
   try{if(!session)throw sessionExpired();data=await vtcRequest({data:{path,method,body},signal:options.signal});if(method==='GET')rememberRead(path,data);}catch(e){
    // No network: reads come from the phone, settings wait to be sent; everything else still needs the server.
    if(isNetworkFailure(e)){
     if(method==='GET'){const saved=recallRead(path);if(saved!==undefined)return json(saved);}
     // Background signals (GPS position, online time, push token) are simply skipped: the next one replaces them.
     else if(BACKGROUND_POSTS.test(String(path))||queueSetting(path,method,body))return json({ok:true,offline:true});
     // Only actions that truly need the database get a message; callers can recognise OFFLINE and queue them.
     return json({error:'Cette action nécessite la base de données : réessayez avec du réseau.',code:'OFFLINE'},503);}
    if(/unauthori[sz]ed|authorization header|jwt|ACCOUNT_UNAVAILABLE/i.test(String(e?.message||'')))throw sessionExpired();throw e;}
  }
  if ((options.method || 'GET') !== 'GET' && !/\/(location|online-time|push-token|estimate)$/.test(String(path))) queueMicrotask(() => publishRefresh(true));
  return new Response(JSON.stringify(data),{status:200,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
 }catch(error){
  if(error.message==='DRIVER_SUSPENDED'){
   publishRefresh();
   return new Response(JSON.stringify({error:'Votre accès chauffeur est suspendu. Contactez l’assistance.',code:'DRIVER_SUSPENDED'}),{status:403,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
  }
  return new Response(JSON.stringify({error:error.message||'Une erreur est survenue'}),{status:400,headers:{'Content-Type':'application/json'}});
 }
}
