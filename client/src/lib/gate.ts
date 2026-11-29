// Uygulama açıkken kapı çerezi süresi dolarsa (12 saat) kısa kontrolü sayfadan çıkmadan yeniler.
// Doğrulama kartı hemen görünür; başarılı olunca kısa bir an "Başarılı!" gösterip kapanır.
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
  const title = el('h2', 'gate__title', 'Kısa bir kontrol');
  title.id = 'gate-title';
  const text = el('p', 'gate__text', 'Robot olmadığını doğruluyoruz.');
  const box = el('div', 'gate__widget');
  card.append(el('span', 'gate__spark'), title, text, box);
  overlay.append(card);
  document.body.append(overlay);
  requestAnimationFrame(() => overlay.classList.add('is-visible'));
  try {
    await passGate(box, sitekey, {
      interactive(on) {
        if (on) text.textContent = 'Kutucuğa dokun, hemen devam edelim.';
      },
    });
    text.textContent = 'Teşekkürler, devam ediyoruz.';
    await new Promise((r) => setTimeout(r, 700));
  } finally {
    overlay.classList.add('is-leaving');
    setTimeout(() => overlay.remove(), 320);
  }
}
