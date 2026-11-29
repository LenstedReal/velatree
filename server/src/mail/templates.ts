// Markalı, koyu temalı HTML e-postalar (tablo tabanlı, e-posta istemcisi uyumlu) + düz metin.
import type { MailMessage } from './mailer.ts';

interface Brand {
  name: string;
  baseUrl: string;
  supportEmail: string;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

function layout(brand: Brand, o: { preheader: string; title: string; paragraphs: string[]; cta?: { label: string; url: string }; note?: string }) {
  const p = o.paragraphs.map((t) => `<p style="margin:0 0 16px;color:#c9cfdd;font-size:15px;line-height:1.7">${esc(t)}</p>`).join('');
  const button = o.cta
    ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr><td style="border-radius:12px;background:linear-gradient(105deg,#55e7ff,#a2caff)"><a href="${esc(o.cta.url)}" style="display:inline-block;padding:14px 26px;color:#041014;font-weight:700;font-size:14px;text-decoration:none;border-radius:12px">${esc(o.cta.label)}</a></td></tr></table>
       <p style="margin:0 0 20px;color:#6c7489;font-size:12px;line-height:1.6">Düğme çalışmazsa bu adresi tarayıcına yapıştır:<br><span style="color:#8fd8ea;word-break:break-all">${esc(o.cta.url)}</span></p>`
    : '';
  const html = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>${esc(o.title)}</title></head>
<body style="margin:0;padding:0;background:#04050a;font-family:Inter,Segoe UI,Arial,sans-serif">
<span style="display:none!important;opacity:0;color:transparent;height:0;width:0;overflow:hidden">${esc(o.preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#04050a;padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#0d111c;border:1px solid rgba(166,183,220,.16);border-radius:22px;overflow:hidden">
<tr><td style="padding:28px 32px 8px"><div style="font-family:Georgia,serif;letter-spacing:.28em;font-size:13px;color:#f6c661">✦ ${esc(brand.name.toUpperCase())}</div></td></tr>
<tr><td style="padding:12px 32px 8px"><h1 style="margin:0 0 18px;color:#f3f5fb;font-size:24px;line-height:1.3;font-weight:700">${esc(o.title)}</h1>${p}${button}
${o.note ? `<p style="margin:0 0 8px;color:#6c7489;font-size:12px;line-height:1.6">${esc(o.note)}</p>` : ''}</td></tr>
<tr><td style="padding:18px 32px 28px;border-top:1px solid rgba(166,183,220,.12)"><p style="margin:0;color:#6c7489;font-size:11px;line-height:1.7">Bu e-posta ${esc(brand.name)} hesabınla ilgili olduğu için gönderildi. Yardım için: <a href="mailto:${esc(brand.supportEmail)}" style="color:#8fd8ea">${esc(brand.supportEmail)}</a><br><a href="${esc(brand.baseUrl)}/legal/privacy" style="color:#8fd8ea">Gizlilik Politikası</a></p></td></tr>
</table></td></tr></table></body></html>`;
  const text = [o.title, '', ...o.paragraphs, '', ...(o.cta ? [`${o.cta.label}: ${o.cta.url}`, ''] : []), ...(o.note ? [o.note, ''] : []), `— ${brand.name}`, brand.supportEmail].join('\n');
  return { html, text };
}

export function verifyEmailMail(brand: Brand, to: string, name: string, url: string): MailMessage {
  const { html, text } = layout(brand, {
    preheader: 'E-posta adresini doğrula ve ağacını herkese açabilirsin.',
    title: `Hoş geldin ${name}, son bir adım kaldı`,
    paragraphs: ['Hesabını güvene almak ve ağacını herkese açmak, mektup bırakmak ve Premium almak için e-posta adresini doğrula.', 'Bağlantı 48 saat geçerlidir ve yalnızca bir kez kullanılabilir.'],
    cta: { label: 'E-postamı doğrula', url },
    note: 'Bu hesabı sen oluşturmadıysan bu e-postayı yok sayabilirsin.',
  });
  return { to, subject: `${brand.name} · E-posta adresini doğrula`, html, text, tag: 'verify_email' };
}

export function resetPasswordMail(brand: Brand, to: string, url: string): MailMessage {
  const { html, text } = layout(brand, {
    preheader: 'Şifre sıfırlama bağlantın — 30 dakika geçerli.',
    title: 'Şifreni sıfırla',
    paragraphs: ['Hesabın için bir şifre sıfırlama isteği aldık. Yeni şifreni belirlemek için aşağıdaki düğmeyi kullan.', 'Bağlantı 30 dakika geçerlidir ve yalnızca bir kez kullanılabilir. Şifren değiştiğinde tüm cihazlardaki oturumların kapanır.'],
    cta: { label: 'Yeni şifre belirle', url },
    note: 'Bu isteği sen yapmadıysan bir şey yapmana gerek yok; şifren değişmeyecek.',
  });
  return { to, subject: `${brand.name} · Şifre sıfırlama`, html, text, tag: 'reset_password' };
}

export function passwordChangedMail(brand: Brand, to: string): MailMessage {
  const { html, text } = layout(brand, {
    preheader: 'Hesabının şifresi değiştirildi.',
    title: 'Şifren değiştirildi',
    paragraphs: ['Hesabının şifresi az önce değiştirildi ve diğer cihazlardaki oturumlar kapatıldı.', `Bu değişikliği sen yapmadıysan hemen şifreni sıfırla ve ${brand.supportEmail} adresine yaz.`],
    cta: { label: 'Şifremi sıfırla', url: `${brand.baseUrl}/forgot-password` },
  });
  return { to, subject: `${brand.name} · Şifren değiştirildi`, html, text, tag: 'password_changed' };
}

export function accountDeletedMail(brand: Brand, to: string): MailMessage {
  const { html, text } = layout(brand, {
    preheader: 'Hesabın ve ağaçların silindi.',
    title: 'Hesabın silindi',
    paragraphs: ['İsteğin üzerine hesabın, ağaçların ve ağaçlarına bırakılan mesajlar kalıcı olarak silindi.', 'Başka ağaçlara bıraktığın mesajlar ise kimliğinden ayrılarak “Anonim” olarak kaldı.', 'Bizimle olduğun için teşekkürler. Kapımız her zaman açık.'],
  });
  return { to, subject: `${brand.name} · Hesabın silindi`, html, text, tag: 'account_deleted' };
}

export function unlockMail(brand: Brand, to: string, name: string, count: number, url: string): MailMessage {
  const { html, text } = layout(brand, {
    preheader: `${count} mühür kırıldı. Mektupların seni bekliyor.`,
    title: `Mutlu yıllar ${name}! Mektupların açıldı ✦`,
    paragraphs: [`Ağacına bırakılan ${count} not, mektup ve hediye az önce açıldı.`, 'Zarfları tek tek aç, mühürleri kır; hepsi yalnızca senin için.', 'Okuma dönemi 31 Ocak’a kadar sürüyor. Sonrasında ağaçlar bir sonraki sezona kadar uykuya dalar.'],
    cta: { label: 'Mektuplarımı aç', url },
  });
  return { to, subject: `${brand.name} · Mektupların açıldı!`, html, text, tag: 'unlock' };
}

export function accountExistsMail(brand: Brand, to: string): MailMessage {
  const { html, text } = layout(brand, {
    preheader: 'Bu e-posta ile zaten bir hesabın var.',
    title: 'Zaten bir hesabın var',
    paragraphs: ['Biri (muhtemelen sen) bu e-posta adresiyle yeni bir hesap açmayı denedi. Bu adresle zaten kayıtlısın.', 'Şifreni hatırlamıyorsan aşağıdan sıfırlayabilirsin.'],
    cta: { label: 'Şifremi sıfırla', url: `${brand.baseUrl}/forgot-password` },
  });
  return { to, subject: `${brand.name} · Hesabın zaten var`, html, text, tag: 'account_exists' };
}
