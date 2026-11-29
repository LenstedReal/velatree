import { z } from 'zod';

export const normalizeEmail = (email: string): string => email.normalize('NFKC').trim().toLowerCase();

const COMMON_PASSWORDS = new Set([
  '12345678', '123456789', '1234567890', '12341234', '87654321', '11111111', '00000000', 'password', 'password1', 'password123',
  'qwerty12', 'qwerty123', 'qwertyuiop', '1q2w3e4r', '1q2w3e4r5t', 'asdfghjk', 'abc12345', 'iloveyou', 'admin123', 'welcome1',
  'sifre123', 'şifre123', 'parola123', 'galatasaray', 'fenerbahce', 'fenerbahçe', 'besiktas', 'beşiktaş', 'trabzonspor', 'christmas',
  'merrychristmas', 'yilbasi2026', 'yılbaşı2026', 'velaglowtree', 'velatree',
]);

const stripControl = (value: string) => value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '');

export const emailSchema = z
  .string({ required_error: 'E-posta adresi gerekli.' })
  .trim()
  .min(3, 'E-posta adresi çok kısa.')
  .max(254, 'E-posta adresi çok uzun.')
  .email('Geçerli bir e-posta adresi gir.');

export const passwordSchema = z
  .string({ required_error: 'Şifre gerekli.' })
  .min(8, 'Şifre en az 8 karakter olmalı.')
  .max(128, 'Şifre en fazla 128 karakter olabilir.')
  .refine((v) => !COMMON_PASSWORDS.has(v.toLocaleLowerCase('tr-TR')), 'Bu şifre çok yaygın; daha özgün bir şifre seç.')
  .refine((v) => new Set(v).size >= 4, 'Şifre çok tekdüze; farklı karakterler kullan.');

export const displayNameSchema = z
  .string({ required_error: 'Ad gerekli.' })
  .trim()
  .min(2, 'Ad en az 2 karakter olmalı.')
  .max(32, 'Ad en fazla 32 karakter olabilir.')
  .regex(/^[\p{L}\p{N} ._'’-]+$/u, "Adında yalnızca harf, rakam, boşluk ve . _ ' - kullanabilirsin.");

const mustBeTrue = (message: string) => z.literal(true, { errorMap: () => ({ message }) });

export const registerSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    displayName: displayNameSchema,
    acceptTerms: mustBeTrue('Devam etmek için Kullanım Koşulları ve Gizlilik Politikası’nı kabul etmelisin.'),
    ageConfirmed: mustBeTrue('Hizmeti kullanmak için en az 13 yaşında olmalısın.'),
    turnstileToken: z.string().max(4096).optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    const local = normalizeEmail(v.email).split('@')[0] ?? '';
    if (local.length >= 4 && v.password.toLocaleLowerCase('tr-TR').includes(local)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['password'], message: 'Şifren e-posta adresini içermemeli.' });
    }
  });

export const loginSchema = z.object({ email: emailSchema, password: z.string().min(1, 'Şifre gerekli.').max(128), turnstileToken: z.string().max(4096).optional() }).strict();
export const forgotPasswordSchema = z.object({ email: emailSchema, turnstileToken: z.string().max(4096).optional() }).strict();
export const tokenSchema = z.string().min(20, 'Bağlantı geçersiz.').max(200, 'Bağlantı geçersiz.').regex(/^[\w-]+$/, 'Bağlantı geçersiz.');
export const verifyEmailSchema = z.object({ token: tokenSchema }).strict();
export const resetPasswordSchema = z.object({ token: tokenSchema, password: passwordSchema }).strict();
export const changePasswordSchema = z
  .object({ currentPassword: z.string().min(1, 'Mevcut şifren gerekli.').max(128), newPassword: passwordSchema })
  .strict()
  .refine((v) => v.currentPassword !== v.newPassword, { path: ['newPassword'], message: 'Yeni şifre mevcut şifrenden farklı olmalı.' });

export const profileUpdateSchema = z
  .object({
    displayName: displayNameSchema.optional(),
    avatar: z.string().regex(/^av_[a-z0-9_]{2,24}$/, 'Geçersiz avatar.').optional(),
    settings: z
      .object({ emailNotifications: z.boolean().optional(), locale: z.enum(['tr', 'en']).optional() })
      .strict()
      .optional(),
  })
  .strict();

export const deleteAccountSchema = z
  .object({
    password: z.string().max(128).optional(), // Google ile açılmış, şifresiz hesaplarda yok
    confirm: z.string().refine((v) => v.trim().toLocaleUpperCase('tr-TR') === 'SİL', 'Onaylamak için SİL yaz.'),
  })
  .strict();

// Tarayıcı bildirimi aboneliği (PushSubscription.toJSON() biçimi)
const pushKey = (min: number, max: number) => z.string().min(min).max(max).regex(/^[A-Za-z0-9_-]+=*$/, 'Geçersiz bildirim anahtarı.');
export const pushSubscribeSchema = z
  .object({ endpoint: z.string().url().max(1024), expirationTime: z.number().nullable().optional(), keys: z.object({ p256dh: pushKey(80, 100), auth: pushKey(16, 32) }).strict() })
  .strict();
export const pushUnsubscribeSchema = z.object({ endpoint: z.string().url().max(1024) }).strict();

export const privacySchema = z.enum(['public', 'unlisted', 'friends', 'private']);
export const handleSchema = z.string().trim().toLowerCase().regex(/^[a-z0-9_.]{3,20}$/, 'Kullanıcı adı 3–20 karakter; harf, rakam, nokta ve alt çizgi.');
export const friendRequestSchema = z.object({ handle: handleSchema }).strict();
export const friendRespondSchema = z.object({ accept: z.boolean() }).strict();
export const walletUnlockSchema = z.object({ itemId: z.string().min(3).max(64).regex(/^[a-z0-9_]+$/) }).strict();
export const characterClaimSchema = z.object({ stage: z.number().int().min(1).max(4) }).strict();
export const adminReportSchema = z.object({ status: z.enum(['reviewed', 'dismissed']) }).strict();
export const adminSuspendSchema = z.object({ suspended: z.boolean() }).strict();
const catalogId = z.string().min(3).max(64).regex(/^[a-z0-9_]+$/, 'Geçersiz katalog kimliği.');

export const treeCreateSchema = z
  .object({
    title: z.string().trim().min(1, 'Ağacına bir ad ver.').max(48, 'Ad en fazla 48 karakter olabilir.').transform(stripControl),
    modelId: catalogId,
    sceneId: catalogId,
    topperId: catalogId,
    privacy: privacySchema.default('unlisted'),
    allowMessages: z.boolean().default(true),
    allowOrnaments: z.boolean().default(true),
    allowGuests: z.boolean().optional(), // artık kullanılmıyor (herkes giriş yapar)
  })
  .strict();

export const treeUpdateSchema = z
  .object({
    expectedRevision: z.number().int().positive(),
    title: z.string().trim().min(1).max(48).transform(stripControl).optional(),
    modelId: catalogId.optional(),
    sceneId: catalogId.optional(),
    topperId: catalogId.optional(),
    privacy: privacySchema.optional(),
    allowMessages: z.boolean().optional(),
    allowOrnaments: z.boolean().optional(),
    allowGuests: z.boolean().optional(),
  })
  .strict();

const coord = z.number().finite().min(-50).max(50);
const angle = z.number().finite().min(-Math.PI * 4).max(Math.PI * 4);
export const transformSchema = z
  .object({
    position: z.object({ x: coord, y: coord, z: coord }).strict(),
    rotation: z.object({ x: angle, y: angle, z: angle }).strict(),
    scale: z.number().finite().min(0.2).max(3),
  })
  .strict();

export const layoutSaveSchema = z
  .object({
    expectedRevision: z.number().int().positive(),
    items: z
      .array(
        z
          .object({
            uid: z.string().min(1).max(40).regex(/^[\w-]+$/),
            catalogId,
            transform: transformSchema,
            visible: z.boolean().default(true),
          })
          .strict(),
      )
      .max(400, 'Bir ağaçta en fazla 400 süs olabilir.'),
  })
  .strict();

export const messageCreateSchema = z
  .object({
    kind: z.enum(['note', 'letter', 'gift']),
    giftId: z.string().min(3).max(64).regex(/^[a-z0-9_]+$/).optional(),
    content: z.string().trim().min(1, 'Boş bir mesaj gönderemezsin.').max(2000, 'Mektup en fazla 2000 karakter olabilir.').transform(stripControl),
    anonymous: z.boolean().optional(), // eski istemcilerle uyum; adı gizli mesaj yok, yok sayılır
    guestName: z.string().trim().max(32).transform(stripControl).optional(), // eski istemcilerle uyum; yok sayılır
    ornament: z.object({ catalogId, transform: transformSchema.optional() }).strict(),
    turnstileToken: z.string().max(4096).optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.kind === 'note' && v.content.length > 280) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['content'], message: 'Not en fazla 280 karakter olabilir; daha uzunu için mektup seç.' });
    }
    if (v.kind === 'gift' && !v.giftId) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['giftId'], message: 'Bir hediye kutusu seç.' });
    if (v.kind === 'gift' && v.content.length > 500) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['content'], message: 'Hediye kartı en fazla 500 karakter olabilir.' });
  });

export const messageStatusSchema = z.object({ status: z.enum(['visible', 'hidden']) }).strict();

export const reportSchema = z
  .object({
    targetType: z.enum(['message', 'tree', 'user']),
    targetId: z.string().min(3).max(64),
    reason: z.enum(['spam', 'harassment', 'hate', 'sexual', 'self_harm', 'personal_info', 'other']),
    note: z.string().trim().max(500).transform(stripControl).optional(),
  })
  .strict();

export const blockSchema = z.object({ messageId: z.string().uuid() }).strict();

export const checkoutSchema = z
  .object({
    sku: z.string().min(3).max(80).regex(/^[a-z0-9_]+$/),
    acceptDigitalDelivery: mustBeTrue('Dijital içeriğin hemen teslim edilmesini onaylaman gerekiyor.'),
  })
  .strict();

export const pageQuerySchema = z.object({ page: z.coerce.number().int().min(1).max(500).default(1) });
export const discoverQuerySchema = z.object({ sort: z.enum(['new', 'popular']).default('new'), page: z.coerce.number().int().min(1).max(5).default(1) });

export const slugPattern = /^[0-9A-Za-z]{10}$/;
export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type RegisterInput = z.infer<typeof registerSchema>;
export type TreeCreateInput = z.infer<typeof treeCreateSchema>;
export type TreeUpdateInput = z.infer<typeof treeUpdateSchema>;
export type LayoutSaveInput = z.infer<typeof layoutSaveSchema>;
export type MessageCreateInput = z.infer<typeof messageCreateSchema>;
export type Transform = z.infer<typeof transformSchema>;
