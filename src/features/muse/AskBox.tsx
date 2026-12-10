/* ✨ Muse: the bottom of the panel (contract §3.2, §3.3, §3.5). 📷 « Photo » (made ready on the phone: photo.ts), 🎤
   « Parler » (the browser's dictation, French of Québec or English), the box « Demande à Muse… », « Envoyer » — « Arrêter »
   (red outline) while an answer comes. A computer: Entrée envoie, Maj+Entrée = a new line. A phone: its keyboard has no
   Shift, so Enter is a new line; after dictation it sends by itself after 3 s of silence (« Envoi dans 3 s · Annuler »,
   §17 question 11). The words typed and the photos stay when the panel closes (session.ts). */
import { useEffect, useRef, useState } from 'preact/hooks';
import { Camera, Mic, X } from 'lucide-preact';
import { net } from '../../data/sync';
import { wide } from '../../platform/media';
import { t } from '../../lib/i18n';
import { Button, IconButton } from '../../ui';
import { draft, pics, busy, send, stop, inputFault, MAX_QUESTION } from './session';
import { addPhotos, MAX_PHOTOS } from './photo';
import { recognition, heard, dictLang, countdown, SEND_AFTER_S, type Recognition, type Countdown } from './speech';

export function AskBox(p: { off: boolean }) {
  const input = useRef<HTMLTextAreaElement>(null), file = useRef<HTMLInputElement>(null);
  const rec = useRef<Recognition | null>(null), timer = useRef<Countdown | null>(null);
  const [listening, setListening] = useState(false);
  const [left, setLeft] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [making, setMaking] = useState(false);
  const SR = recognition();
  const working = busy.value, online = net.value.online, text = draft.value, photos = pics.value;
  const tooLong = text.trim().length > MAX_QUESTION;
  const can = online && !p.off && !working && !making && !inputFault(text);
  // read again when it fires (the send after silence fires from the render where the dictation began)
  const live = useRef({ off: p.off, making });
  live.current = { off: p.off, making };
  const ready = () => net.value.online && !live.current.off && !busy.value && !live.current.making && !inputFault(draft.value);

  const quiet = () => { timer.current?.cancel(); timer.current = null; setLeft(null); };
  useEffect(() => {
    const id = setTimeout(() => { if (wide.value) input.current?.focus(); }, 60);
    // the panel closes while listening or counting: the microphone and the send stop with it
    return () => { clearTimeout(id); rec.current?.abort(); rec.current = null; timer.current?.cancel(); };
  }, []);

  const go = () => { quiet(); if (ready()) { setNote(null); void send(); } };
  function dictate() {
    if (!SR) return;
    quiet();
    if (listening) { rec.current?.stop(); return; }
    const r = new SR();
    rec.current = r;
    r.lang = dictLang(); r.interimResults = true; r.continuous = false;
    const before = draft.value;
    let got = false;
    r.onresult = (e) => { draft.value = heard(before, e.results); got = true; };
    r.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') setNote(t('muse.micDenied')); };
    r.onend = () => {
      setListening(false);
      if (rec.current !== r) return;
      rec.current = null;
      // a phone: the silence after the words sends them, unless « Annuler » (a computer sends with Entrée)
      if (got && !wide.value && draft.value.trim()) timer.current = countdown(SEND_AFTER_S, setLeft, () => { timer.current = null; setLeft(null); go(); });
    };
    setNote(null);
    setListening(true);
    try { r.start(); } catch { setListening(false); rec.current = null; }
  }
  async function choose(list: FileList | null) {
    if (!list?.length) return;
    setMaking(true);
    try {
      const r = await addPhotos(pics.value, [...list]);
      pics.value = r.photos;
      setNote(r.fault ? t(`errors.${r.fault}`) : null);
    } finally { setMaking(false); if (file.current) file.current.value = ''; }
  }

  return (
    <footer class="muse-foot">
      {photos.length > 0 && (
        <div class="muse-pics" data-testid="muse-pics">
          {photos.map((src, i) => (
            <span key={i} class="muse-pic">
              <img src={src} alt={t('muse.photoN', { n: i + 1 })} />
              <button type="button" class="muse-pic-x" aria-label={t('muse.removePhoto')} onClick={() => { pics.value = photos.filter((_, k) => k !== i); }}><X size={14} /></button>
            </span>
          ))}
        </div>
      )}
      {left !== null && (
        <div class="muse-countdown" role="status" data-testid="muse-countdown">
          <span>{t('muse.sendIn', { n: left })}</span>
          <Button size="sm" variant="ghost" onClick={quiet} data-testid="muse-countdown-cancel">{t('muse.cancelSend')}</Button>
        </div>
      )}
      {(note || tooLong) && <p class="muse-note" role="alert" data-testid="muse-note">{tooLong ? t('errors.at.muse.too_long') : note}</p>}
      <textarea ref={input} class="textarea muse-input" rows={1} value={text} placeholder={t('muse.placeholder')} aria-label={t('muse.ask')} data-testid="muse-ask"
        onInput={(e) => { quiet(); draft.value = (e.target as HTMLTextAreaElement).value; }}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && wide.value) { e.preventDefault(); go(); } }} />
      <div class="muse-row">
        <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => void choose((e.target as HTMLInputElement).files)} data-testid="muse-photo-input" />
        <IconButton icon={<Camera size={20} />} label={t('muse.photo')} disabled={p.off || working || making || photos.length >= MAX_PHOTOS} onClick={() => file.current?.click()} data-testid="muse-photo" />
        {SR && <IconButton icon={<Mic size={20} />} label={listening ? t('muse.listening') : t('muse.talk')} pressed={listening} class={listening ? 'muse-listening' : ''} disabled={p.off || working} onClick={dictate} data-testid="muse-mic" />}
        <span class="grow faint small muse-keys">{wide.value && t('muse.keys')}</span>
        {working
          ? <Button variant="danger" onClick={() => stop()} data-testid="muse-stop">{t('muse.stop')}</Button>
          : <Button variant="primary" disabled={!can} onClick={go} data-testid="muse-send">{t('muse.send')}</Button>}
      </div>
    </footer>
  );
}
