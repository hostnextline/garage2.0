/* « Texto entrant » (an owner who switched it on for their own account: `prefs.texts`): when somebody texts the garage's
   number, a conversation bubble shows at the bottom of every screen, like a messenger on the web: a small window (the
   texts both ways, an answer: ChatWindow.tsx), « Réduire » makes it a round head with the count of new texts, « Fermer »
   puts it away until that number writes again. On a computer a new text opens the small window; on a phone it arrives
   as a round head with a few words (never over the work in hand). When more conversations wait than fit, the last head
   is « +N » and opens the next one. Loading: useIncomingTexts.ts; state on the device: store.ts; rules: bubbles.ts. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { MessageCircle } from 'lucide-preact';
import { t } from '../../lib/i18n';
import { formatPhone } from '../../lib/text';
import { customersList, customerName } from '../../data/select';
import { access } from '../../data/auth';
import { Avatar } from '../../ui';
import { phoneOwners } from '../../shared/customers/dupes';
import { wide } from '../../platform/media';
import { route } from '../../platform/router';
import { museOpen, setMuseOpen, museState, museCovers, textInView, textsOn, callsOn, checkTexts } from '../../services/bubbles';
import { openChat, minimiseChat, closeChat, unread, textsOf, phoneId, type Chat } from '../../shared/customers/texts';
import { ChatWindow } from './ChatWindow';
import { useIncomingTexts } from './useIncomingTexts';
import { chats, setChats } from './store';
import { bubblePlan, openAsked, heldBy } from './bubbles';
import { repairPushOnce } from './pushRepair';
import { openFromAlert } from './fromAlert';
import '../../shared/customers/conversation.css';

export function TextHost() {
  const on = textsOn();
  const texts = useIncomingTexts(on);
  const who = access.value?.id || null;
  // the alert while the app is closed (texts and calls use the same device address): the server gets a working address of
  // this device back if it lost it (comms-guide-08)
  const calls = callsOn();
  useEffect(() => { if ((on || calls) && who) void repairPushOnce(who); }, [on, calls, who]);
  // a tap on a text's alert while the app is open: that number's conversation opens, a bubble made for it when the text
  // came in while the app was hidden, and the texts are read at once to fill it (comms-guide-14)
  const seen = useRef(texts); seen.current = texts;
  // ✨ Muse's sheet covers a phone's screen: the window waits as a head, and opening one folds the sheet; a computer keeps
  // the window beside the docked panel (contract §3.3)
  const covered = museCovers(museOpen.value && museState() !== 'hidden', wide.value);
  const fold = () => { if (covered) setMuseOpen(false); };
  useEffect(() => (on ? openFromAlert((phone) => { fold(); setChats(openAsked(chats.value, phone, seen.current)); checkTexts(); }) : undefined), [on, covered]);
  // ERRATA 90: the booking screen of a Muse card (« Modifier ») — the window folds into its head while it is on (kept as it
  // was: drawn hidden, its words, its strip and its card button untouched) and comes back when the person leaves the
  // screen; a tap on the head opens it anyway (for this screen). A phone draws the heads at the top right there, clear of
  // the screen's bottom bar (conversation.css); no « peek » over the bar meanwhile
  const card = heldBy(route.value);
  const [freed, setFreed] = useState<string | null>(null);
  useEffect(() => { if (!card) setFreed(null); }, [card]);
  const held = !!card && freed !== card;
  const { win, round, more, peek: young } = bubblePlan(chats.value, texts, covered || held);
  const kept = held && !covered ? chats.value.find((c) => c.state === 'open') || null : null;
  const drawn = win || kept;
  const peek = held ? null : young;
  // the customer's newest text in the window on screen: Muse's « where » (contract §5.3.3)
  const inView = win ? textsOf(texts, win.phone).pop()?.id ?? null : null;
  useEffect(() => { textInView.value = inView; return () => { textInView.value = null; }; }, [inView]);
  if (!on) return null;

  const known = (c: Chat) => phoneOwners(c.phone, customersList.value)[0] || null;
  const whoOf = (c: Chat) => { const k = known(c); return k ? customerName(k) : c.name; };
  const open = (c: Chat) => { fold(); if (held) setFreed(card); setChats(openChat(chats.value, c.phone, texts)); };
  const moreLabel = more.length ? t('conversation.bubble.more', { n: more.length }) : '';
  return (
    <>
      {drawn && <ChatWindow key={phoneId(drawn.phone)} chat={drawn} texts={textsOf(texts, drawn.phone)} who={whoOf(drawn)} customerId={known(drawn)?.id || null} held={!win}
        onMin={() => setChats(minimiseChat(chats.value, drawn.phone, texts))} onClose={() => setChats(closeChat(chats.value, drawn.phone, texts))} />}
      {peek && (
        <button type="button" class="conv-peek" onClick={() => open(peek.chat)} data-testid="text-peek">
          <b class="ellipsis">{whoOf(peek.chat) || formatPhone(peek.chat.phone)}</b>
          <span>{peek.text.body || t('conversation.bubble.noWords')}</span>
        </button>
      )}
      {round.length > 0 && (
        <div class={`conv-heads${held ? ' is-held' : ''}`} data-testid="text-heads">
          {round.map((c) => {
            const who = whoOf(c), n = unread(c, texts), label = who || formatPhone(c.phone);
            return (
              <button key={phoneId(c.phone)} type="button" class="conv-head-btn" onClick={() => open(c)} title={label}
                aria-label={n ? `${t('conversation.bubble.open', { name: label })}, ${t('conversation.bubble.unread', { n })}` : t('conversation.bubble.open', { name: label })} data-testid="text-head">
                {who ? <Avatar name={who} /> : <MessageCircle size={24} aria-hidden="true" />}
                {n > 0 && <span class="conv-head-count" data-testid="text-head-count">{n > 9 ? '9+' : n}</span>}
              </button>
            );
          })}
          {more.length > 0 && (
            <button type="button" class="conv-head-btn" onClick={() => open(more[0])} title={moreLabel} aria-label={moreLabel} data-testid="text-head-more">
              <b>+{more.length}</b>
            </button>
          )}
        </div>
      )}
    </>
  );
}
