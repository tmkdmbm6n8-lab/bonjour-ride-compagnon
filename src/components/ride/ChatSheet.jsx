'use client';

import CloseControl from "@/components/ui/CloseControl";
import Modal from "@/components/ui/Modal";
import ChatAttachments from "./ChatAttachments";
import ChatMedia from "./ChatMedia";
import { CHAT_NOTICE } from "@/lib/ride-chat";
import {apiFetch as fetch} from '@/lib/archive-fetch';
import { useCallback, useEffect, useRef, useState } from 'react';
import RideCall from './RideCall';
import { createPortal } from 'react-dom';
import { Phone, Send, MessageCircle } from 'lucide-react';
import { useToast } from '@/components/ui/Toast';
import useVisualViewport from '@/hooks/useVisualViewport';

/**
 * In-ride chat panel. Messages arrive via the socket (parent owns the
 * list); sending goes through the REST API so it's persisted.
 */
export default function ChatSheet(props) {
  const [calling, setCalling] = useState(false);
  const endCall = useCallback(() => setCalling(false), []);
  // Bouton « Appeler » hors de la messagerie : chaque appui augmente callRequest.
  useEffect(() => { if (props.callRequest) setCalling(true); }, [props.callRequest]);
  // L’appel reste ouvert quand la discussion est fermée.
  return <>
    <RideCall key={props.rideId} rideId={props.rideId} role={props.role} messages={props.messages} outgoing={calling} onEnd={endCall}
      name={props.counterpartName || (props.role === 'rider' ? 'Votre chauffeur' : 'Passager')} />
    <ChatPanel {...props} calling={calling} onCall={() => setCalling(true)} />
  </>;
}

function ChatPanel({ rideId, role, messages, open, onClose, counterpartName, calling, onCall }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [moderating, setModerating] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const blockTarget = role === 'rider' ? 'ce conducteur' : 'cette utilisatrice';

  useEffect(() => { setConfirmBlock(false); }, [open, rideId]);

  async function moderate(action, messageId) {
    if (moderating) return;
    if (action === 'report-message' && !window.confirm('Signaler ce message à l’assistance StrasDrive ?')) return;
    setModerating(true);
    try {
      const res = await fetch(`/api/rides/${rideId}/${action}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(messageId ? { messageId, reason: 'Contenu abusif ou inapproprié' } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Action impossible');
      if (action === 'block' || action === 'unblock') setBlocked(action === 'block');
      if (action === 'block') setConfirmBlock(false);
      toast(action === 'report-message' ? 'Signalement transmis à l’assistance.' : action === 'block' ? (role === 'rider' ? 'Conducteur bloqué pour les prochaines courses.' : 'Utilisatrice bloquée pour les prochaines courses.') : (role === 'rider' ? 'Conducteur débloqué.' : 'Utilisatrice débloquée.'), 'success');
    } catch (err) { toast(err.message || 'Action impossible', 'error'); }
    finally { setModerating(false); }
  }
  const listRef = useRef(null);
  const toast = useToast();
  const [isPhone, setIsPhone] = useState(false);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 640px), (pointer: coarse)');
    const update = () => setIsPhone(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  const vv = useVisualViewport(open && isPhone);

  useEffect(() => {
    if (open && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [messages, open, vv?.height]);

  async function send(e) {
    e?.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    try {
      const res = await fetch(`/api/rides/${rideId}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: trimmed }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast(data.error || 'Échec de l’envoi du message', 'error');
      } else {
        setText('');
      }
    } catch {
      toast('Échec de l’envoi du message', 'error');
    } finally {
      setSending(false);
    }
  }

  if (!open) return null;

  const sheet = (
    <div
      className={isPhone ? 'card mobile-ride-chat' : 'card animate-in'}
      style={{
        position: isPhone ? 'fixed' : 'absolute',
        ...(isPhone
          ? { top: (vv?.top ?? 0) + 8, left: 8, right: 8, '--ride-chat-visible-height': vv ? `${vv.height}px` : '100dvh', height: vv ? Math.max(0, Math.min(520, vv.height - 16)) : 'min(520px, calc(100dvh - 16px))' }
          : { bottom: 16, right: 16, width: 'min(380px, calc(100% - 32px))', height: 460 }),
        display: 'flex',
        flexDirection: 'column',
        boxShadow: 'var(--shadow-lg)',
        ...(isPhone ? null : { zIndex: 25 }),
        overflow: 'hidden',
      }}
      role="dialog"
      aria-label="Discussion"
    >
      <div
        className="flex items-center justify-between"
        style={{ flexShrink: 0, padding: '12px 16px', borderBottom: '1px solid var(--border)' }}
      >
        <div className="flex items-center gap-2">
          <MessageCircle size={17} style={{ color: 'var(--gold-600)' }} />
          <span className="small" style={{ fontWeight: 700 }}>
            {counterpartName || 'Discussion'}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" className="btn btn-primary btn-sm btn-icon" disabled={calling} onClick={onCall} aria-label="Appeler"><Phone size={16} /></button>
          <button type="button" className="btn btn-sm" disabled={moderating}
            onClick={() => blocked ? moderate('unblock') : setConfirmBlock(true)}>
            {blocked ? 'Débloquer' : 'Bloquer'}
          </button>
          <CloseControl onClick={onClose} label="Fermer la discussion" />
        </div>
      </div>

      <div ref={listRef} className="flex-1" style={{ minHeight: 0, overflowY: 'auto', padding: 14 }}>
        <p className="chat-retention-notice">{CHAT_NOTICE}</p>
        <p className="tiny muted" style={{ padding: '0 14px 8px' }}>
          Message abusif, menace ou harcèlement ?{' '}
          <a href={`/contact?topic=safety&ride=${encodeURIComponent(rideId)}`}>
            Signaler cette discussion à l’assistance
          </a>.
        </p>
        {messages.length === 0 && (
          <p className="tiny muted text-center" style={{ paddingTop: 40 }}> Dites bonjour à votre interlocuteur. </p>
        )}
        <div className="flex-col gap-2">
          {messages.map((m, i) => {
            const mine = m.from === role;
            return (
              <div
                key={i}
                style={m.type === 'audio' ? {
                  alignSelf: mine ? 'flex-end' : 'flex-start',
                  maxWidth: '86%',
                  color: 'var(--ink-400)',
                } : {
                  alignSelf: mine ? 'flex-end' : 'flex-start',
                  maxWidth: '82%',
                  padding: '10px 14px',
                  borderRadius: 18,
                  borderBottomRightRadius: mine ? 4 : 18,
                  borderBottomLeftRadius: mine ? 18 : 4,
                  background: mine ? 'var(--gold-500)' : 'var(--ink-950)',
                  color: mine ? 'var(--ink-950)' : 'var(--text-invert)',
                  fontSize: '1rem',
                  fontWeight: 600,
                  lineHeight: 1.35,
                  boxShadow: 'var(--shadow-sm)',
                  wordBreak: 'break-word',
                }}
              >
                {['audio', 'image'].includes(m.type) ? <ChatMedia message={m} rideId={rideId} /> : m.type === 'location' ? <a href={`https://www.google.com/maps/search/?api=1&query=${m.lat},${m.lng}`} target="_blank" rel="noreferrer" style={{ color: 'inherit', textDecoration: 'underline' }}>📍 Position partagée · ouvrir la carte</a> : m.text}
                {!mine && m.id && <button type="button" disabled={moderating}
                  onClick={() => moderate('report-message', m.id)}
                  aria-label={`Signaler le message ${i + 1}`}
                  style={{ display: 'block', fontSize: '0.72rem', textDecoration: 'underline', marginTop: 5, color: 'inherit' }}>
                  Signaler ce {m.type === 'audio' ? 'vocal' : m.type === 'image' ? 'fichier image' : 'message'}
                </button>}
                {m.at && (
                  <span style={{ display: 'block', fontSize: '0.7rem', fontWeight: 500, opacity: 0.7, marginTop: 2, textAlign: mine ? 'right' : 'left' }}>
                    {mine ? 'Vous · ' : ''}{new Date(m.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <ChatAttachments key={rideId} rideId={rideId} />
      <form
        onSubmit={send}
        className="flex gap-2"
        style={{ flexShrink: 0, padding: 12, borderTop: '1px solid var(--border)' }}
      >
        <input
          className="input flex-1"
          style={{ minWidth: 0, minHeight: 46, fontSize: '1rem' }}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Saisissez un message…"
          maxLength={500}
          aria-label="Message"
        />
        <button
          type="submit"
          className="btn btn-primary btn-icon"
          disabled={!text.trim() || sending}
          aria-label="Envoyer le message"
        >
          <Send size={17} />
        </button>
      </form>
    </div>
  );

  // A map or animated parent can trap position: fixed in its own bounds.
  return (
    <>
      {isPhone ? createPortal(<div className="shell-dark">{sheet}</div>, document.body) : sheet}
      <Modal
        open={confirmBlock}
        onClose={() => setConfirmBlock(false)}
        title={`Bloquer ${blockTarget} ?`}
        portal
        keyboardSafe
        sheetOnMobile={false}
        closable={!moderating}
      >
        <p>Le blocage s’applique aux prochaines courses. La discussion de la course actuelle reste accessible.</p>
        <div className="flex gap-2 mt-4">
          <button type="button" className="btn btn-secondary flex-1" disabled={moderating} onClick={() => setConfirmBlock(false)}>
            Annuler
          </button>
          <button type="button" className="btn btn-primary flex-1" disabled={moderating} onClick={() => moderate('block')}>
            Bloquer
          </button>
        </div>
      </Modal>
    </>
  );
}
