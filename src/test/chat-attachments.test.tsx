// @ts-nocheck
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
const mocks = vi.hoisted(() => ({ fetch:vi.fn(),toast:vi.fn() }));
vi.mock('@/lib/archive-fetch',()=>({apiFetch:mocks.fetch}));
vi.mock('@/components/ui/Toast',()=>({useToast:()=>mocks.toast}));
import ChatAttachments from '@/components/ride/ChatAttachments';
import VoiceNote from '@/components/ride/VoiceNote';
// jsdom has no PointerEvent: without this, clientX is lost and slide distances are not tested.
if (typeof window.PointerEvent === 'undefined') (window as any).PointerEvent = class extends MouseEvent { pointerId:number; constructor(type:string, init:any = {}) { super(type, init); this.pointerId = init.pointerId ?? 1; } };
afterEach(()=>{cleanup();vi.restoreAllMocks();vi.unstubAllGlobals();mocks.fetch.mockReset();mocks.toast.mockReset()});
describe('pièces jointes de discussion',()=>{
 it('partage la position uniquement au clic explicite',async()=>{
  const locate=vi.fn((success:any)=>success({coords:{latitude:48.5,longitude:7.7}}));
  vi.stubGlobal('navigator',{geolocation:{getCurrentPosition:locate}});
  mocks.fetch.mockResolvedValue({ok:true,json:async()=>({ok:true})});
  render(<ChatAttachments rideId="ride"/>);expect(locate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button',{name:'Ajouter une pièce jointe'}));
  fireEvent.click(screen.getByRole('button',{name:'Partager ma position'}));
  await waitFor(()=>expect(mocks.fetch).toHaveBeenCalled());
  expect(JSON.parse(mocks.fetch.mock.calls[0][1].body)).toEqual({type:'location',lat:48.5,lng:7.7});
 });
 it('explique un microphone indisponible sans envoyer de message',async()=>{
  vi.stubGlobal('navigator',{});render(<ChatAttachments rideId="ride"/>);
  fireEvent.click(screen.getByRole('button',{name:'Enregistrer un vocal'}));
  expect(mocks.toast).toHaveBeenCalledWith(expect.stringContaining('navigateur'),'error');expect(mocks.fetch).not.toHaveBeenCalled();
 });
 const micro=(fetchReply:any)=>{
  const stopTrack=vi.fn(), recs:any[]=[], getUserMedia=vi.fn(async()=>({getTracks:()=>[{stop:stopTrack}]}));
  vi.stubGlobal('navigator',{mediaDevices:{getUserMedia}});
  class Recorder { static isTypeSupported(){return true} state='inactive';mimeType='audio/webm';onstop:any;ondataavailable:any;constructor(){recs.push(this)}start(){this.state='recording'}stop(){this.state='inactive';this.ondataavailable?.({data:new Blob(['x'])});this.onstop?.()} }
  vi.stubGlobal('MediaRecorder',Recorder);mocks.fetch.mockReturnValue(fetchReply);
  return {stopTrack,recs,getUserMedia};
 };
 const talk=async()=>{fireEvent.click(screen.getByRole('button',{name:'Enregistrer un vocal'}));return screen.findByRole('button',{name:'Envoyer le vocal'})};
 it('fermer le panneau coupe le micro sans envoyer',async()=>{
  const {stopTrack,recs}=micro(new Promise(()=>{}));const view=render(<ChatAttachments rideId="ride"/>);await talk();
  view.unmount();expect(stopTrack).toHaveBeenCalled();expect(recs[0].state).toBe('inactive');expect(mocks.fetch).not.toHaveBeenCalled();
 });
 it('la croix supprime le vocal, la flèche l’envoie, même pendant un envoi',async()=>{
  const {getUserMedia}=micro(new Promise(()=>{}));render(<ChatAttachments rideId="ride"/>);
  const now=Date.now();await talk();const clock=vi.spyOn(Date,'now').mockReturnValue(now+5000);
  fireEvent.click(screen.getByRole('button',{name:'Supprimer le vocal'}));expect(mocks.fetch).not.toHaveBeenCalled();
  const send=await talk();clock.mockReturnValue(now+10000);fireEvent.click(send);
  await waitFor(()=>expect(mocks.fetch).toHaveBeenCalledTimes(1));expect(mocks.fetch.mock.calls[0][0]).toBe('/api/rides/ride/attachment');
  await talk();expect(getUserMedia).toHaveBeenCalledTimes(1);
 });
 it('un vocal reçu est téléchargé d’avance et joué depuis le téléphone',async()=>{
  const fetchAudio=vi.fn(async()=>({ok:true,blob:async()=>new Blob(['son'],{type:'audio/webm'})}));
  vi.stubGlobal('fetch',fetchAudio);
  const created=vi.fn(()=>'blob:local-vocal');URL.createObjectURL=created;URL.revokeObjectURL=vi.fn();
  const {container}=render(<VoiceNote url="https://stockage/vocal.webm?token=1" duration={4} seed="m1"/>);
  expect(fetchAudio).toHaveBeenCalledWith('https://stockage/vocal.webm?token=1');
  await waitFor(()=>expect(container.querySelector('audio')!.getAttribute('src')).toBe('blob:local-vocal'));
  expect(container.querySelector('audio')!.getAttribute('preload')).toBe('auto');
 });
 it('refuse une image trop grande avant l’envoi',()=>{
  const {container}=render(<ChatAttachments rideId="ride"/>);
  const file=new File([new Uint8Array(4*1024*1024+1)],'photo.jpg',{type:'image/jpeg'});
  fireEvent.change(container.querySelector('input[type="file"]')!,{target:{files:[file]}});
  expect(mocks.fetch).not.toHaveBeenCalled();expect(mocks.toast).toHaveBeenCalledWith(expect.stringContaining('4 Mo'),'error');
 });
});
