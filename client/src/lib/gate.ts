// Uygulama açıkken kapı çerezi süresi dolarsa (12 saat) kısa kontrolü sayfadan çıkmadan yeniler.
// Kontrol çoğunlukla görünmezdir; kart ancak yarım saniyeden uzun sürerse ya da dokunuş gerekirse görünür.
import { passGate } from './turnstile.ts';

let pending: Promise<void> | null = null;

export function ensureGate(sitekey: string): Promise<void> {
  pending ??= run(sitekey).finally(() => { pending = null; });
  return pending;
}

const el = (tag: string, cls: string, text?: string) => {
  const n = document.createElement(tag);
  n.className = cls;
  if (text) n.textContent = text;
  return n;
};

async function run(sitekey: string) {
  const overlay = el('div', 'gate');
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'gate-title');
  const card = el('div', 'gate__card');
  const title = el('h2', 'gate__title', 'Bir saniye…');
  title.id = 'gate-title';
  const text = el('p', 'gate__text', 'Gerçek bir ziyaretçi olduğunu hızlıca kontrol ediyoruz.');
  const box = el('div', 'gate__widget');
  card.append(el('span', 'gate__spark'), title, text, box);
  overlay.append(card);
  document.body.append(overlay);
  const show = setTimeout(() => overlay.classList.add('is-visible'), 500);
  try {
    await passGate(box, sitekey, {
      interactive(on) {
        if (!on) return;
        overlay.classList.add('is-visible');
        text.textContent = 'Kutucuğa dokun, hemen devam edelim.';
      },
    });
  } finally {
    clearTimeout(show);
    overlay.classList.add('is-leaving');
    setTimeout(() => overlay.remove(), 320);
  }
}
