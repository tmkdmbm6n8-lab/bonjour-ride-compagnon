import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Mic, Plus, Image, MapPin, X } from 'lucide-react';
import VoiceWave from './VoiceWave';
import { apiFetch } from '@/lib/archive-fetch';
import { useToast } from '@/components/ui/Toast';
import { vibrate } from '@/lib/native-device';
const toBase64 = blob => new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = reject; reader.readAsDataURL(blob); });
// Micro gardé ouvert quelques secondes après un vocal : le vocal suivant démarre sans attendre le téléphone.
const MIC_IDLE_MS = 20000;
const MIC_CONSTRAINTS = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1, sampleRate: 48000 } };
const isLive = media => { const tracks = media?.getTracks?.() || []; return tracks.length > 0 && tracks.every(t => t.readyState !== 'ended'); };
export default function ChatAttachments({ rideId }) {
  const [menu, setMenu] = useState(false), [recording, setRecording] = useState(false), [seconds, setSeconds] = useState(0), [busy, setBusy] = useState(false), [sending, setSending] = useState(0), [live, setLive] = useState(null);
  const input = useRef(null), recorder = useRef(null), stream = useRef(null), timer = useRef(null), idle = useRef(null), mounted = useRef(true), pending = useRef(false), starting = useRef(false);
  const toast = useToast();
  function releaseMic() { clearTimeout(idle.current); stream.current?.getTracks().forEach(t => t.stop()); stream.current = null; }
  function stopTracks() { clearInterval(timer.current); releaseMic(); }
  function keepMicWarm() { clearInterval(timer.current); clearTimeout(idle.current); idle.current = setTimeout(releaseMic, MIC_IDLE_MS); }
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; if (recorder.current?.state === 'recording') { mode.current = 'discard'; recorder.current.stop(); } stopTracks(); }; }, []);
  async function request(path, body) {
    const res = await apiFetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json(); if (!res.ok) throw new Error(data.error || 'Envoi impossible');
  }
  async function upload(file) {
    if (pending.current) return;
    pending.current = true; setBusy(true);
    try { await request(`/api/rides/${rideId}/attachment`, { mime: file.type, data: await toBase64(file) }); setMenu(false); }
    catch (err) { toast(err.message || 'Échec de l’envoi', 'error'); }
    finally { pending.current = false; if (mounted.current) setBusy(false); }
  }
  // Les vocaux partent en parallèle : l'envoi d'un vocal ne bloque jamais l'enregistrement du suivant.
  async function sendVoice(file, duration) {
    setSending(n => n + 1);
    try { await request(`/api/rides/${rideId}/attachment`, { mime: file.type, data: await toBase64(file), duration }); }
    catch (err) { toast(err.message || 'Échec de l’envoi du vocal', 'error'); }
    finally { if (mounted.current) setSending(n => Math.max(0, n - 1)); }
  }
  const mode = useRef('discard');
  async function startRecording() {
    if (starting.current || recorder.current?.state === 'recording') return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') { toast('Les vocaux ne sont pas disponibles dans ce navigateur.', 'error'); return; }
    starting.current = true; clearTimeout(idle.current);
    try {
      const media = isLive(stream.current) ? stream.current : await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
      if (!mounted.current) { media.getTracks().forEach(t => t.stop()); return; }
      stream.current = media;
      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'].find(type => MediaRecorder.isTypeSupported(type));
      if (!mimeType) throw new Error('Format audio non pris en charge');
      const rec = new MediaRecorder(media, { mimeType, audioBitsPerSecond: 96000 });
      recorder.current = rec; mode.current = 'discard';
      const chunks = [], started = Date.now();
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      rec.onstop = () => {
        if (!mounted.current) { stopTracks(); return; }
        keepMicWarm();
        setRecording(false); setLive(null);
        if (mode.current !== 'send') return;
        const duration = Math.min(60, Math.round((Date.now() - started) / 1000));
        const file = new Blob(chunks, { type: rec.mimeType });
        if (Date.now() - started < 1000) { toast('Vocal trop court.', 'error'); return; }
        if (!file.size || file.size > 1024 * 1024) { toast('Enregistrement vide ou trop volumineux.', 'error'); return; }
        sendVoice(file, Math.max(1, duration));
      };
      rec.onerror = () => { stopTracks(); if (mounted.current) { setRecording(false); setLive(null); toast('Enregistrement interrompu.', 'error'); } };
      rec.start(); setLive(media); setRecording(true); setSeconds(0); setMenu(false);
      timer.current = setInterval(() => { const n = Math.floor((Date.now() - started) / 1000); setSeconds(Math.min(60, n)); if (n >= 60 && rec.state === 'recording') { mode.current = 'send'; rec.stop(); } }, 250);
    } catch (err) { stopTracks(); toast(err.name === 'NotAllowedError' ? 'Autorisez le microphone pour enregistrer un vocal.' : err.message || 'Microphone indisponible', 'error'); }
    finally { starting.current = false; }
  }
  function finish(send) {
    const rec = recorder.current;
    if (rec?.state !== 'recording') return;
    vibrate(20); mode.current = send ? 'send' : 'discard'; rec.stop();
  }
  async function shareLocation() {
    if (pending.current) return;
    if (!navigator.geolocation) { toast('Position indisponible dans ce navigateur.', 'error'); return; }
    pending.current = true; setBusy(true);
    try {
      const pos = await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }));
      if (!mounted.current) return;
      await request(`/api/rides/${rideId}/messages`, { type: 'location', lat: pos.coords.latitude, lng: pos.coords.longitude }); setMenu(false);
    } catch { toast('La position n’a pas pu être partagée. Vérifiez l’autorisation de localisation.', 'error'); }
    finally { pending.current = false; if (mounted.current) setBusy(false); }
  }
  return <div className={`chat-attachments${recording ? ' is-recording' : ''}`}>
    {recording ? <div className="chat-rec" role="group" aria-label="Vocal en cours">
      <button type="button" className="chat-rec-btn" aria-label="Supprimer le vocal" onClick={() => finish(false)}><X size={20} /></button>
      <VoiceWave stream={live} />
      <span className="chat-rec-clock" role="timer">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span>
      <button type="button" className="chat-rec-btn send" aria-label="Envoyer le vocal" onClick={() => finish(true)}><ArrowUp size={20} /></button>
    </div> : <>
      <button type="button" className="btn btn-ghost btn-icon" aria-label={menu ? 'Fermer les pièces jointes' : 'Ajouter une pièce jointe'} aria-expanded={menu} disabled={busy} onClick={() => setMenu(!menu)}><Plus size={20} /></button>
      <span className="chat-att-spacer" />
      {(busy || sending > 0) && <span role="status" className="tiny">Envoi…</span>}
      <button type="button" className="chat-mic" aria-label="Enregistrer un vocal" onClick={startRecording}><Mic size={22} /></button>
      {menu && <div className="chat-attachment-menu"><button type="button" className="btn btn-ghost" disabled={busy} onClick={() => input.current?.click()}><Image size={18} /> Envoyer une image</button><button type="button" className="btn btn-ghost" disabled={busy} onClick={shareLocation}><MapPin size={18} /> Partager ma position</button></div>}
    </>}
    <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (!file) return; if (file.size > 4 * 1024 * 1024) { toast('Image trop volumineuse : 4 Mo maximum.', 'error'); return; } upload(file); }} />
  </div>;
}
