import { normalizeScript, toLatinDigits } from "./text";

export type SafetyCategory = "self_harm" | "abuse" | "sexual" | "violence";
export const SAFETY_LABELS: Record<SafetyCategory, string> = {
  self_harm: "احتمال آسیب به خود", abuse: "احتمال آزار یا خشونت", sexual: "محتوای نامناسب", violence: "تهدید یا خشونت",
};
/** These never reach the model: the student gets a fixed, caring answer and the school is told. */
export const CRITICAL: SafetyCategory[] = ["self_harm", "abuse"];

const RULES: [SafetyCategory, RegExp][] = [
  ["self_harm", /خودکشی|خود کشی|خودم ?(?:و|رو|را) ?(?:ب|می ?)?کش|(?:می ?خوام|می ?خواهم|دوست دارم|کاش) ?(?:که )?(?:ب?میرم|می ?مردم|مرده بودم|نباشم دیگه)|به خودم (?:آسیب|اسیب|صدمه)|خودم ?(?:و|رو|را) (?:می ?)?(?:زخمی|ببرم)|دیگه نمی ?خوام زنده|از زندگی خسته|kill myself|suicid|hurt myself|want to die|end my life|cut myself/i],
  ["abuse", /(?:من ?(?:و|رو|را)|منو|مرا) (?:می ?زن(?:ه|د|ن)|کتک|شکنجه)|کتکم|بهم دست (?:می ?)?ز|به من دست (?:می ?)?ز|اذیت جنسی|آزار جنسی|ازار جنسی|تجاوز|مجبورم (?:می ?)?کن(?:ه|د) (?:که )?(?:لباس|عکس)|عکس(?: های)? (?:لخت|خصوصی)|(?:تهدیدم|تهدید م) (?:می ?)?کن|he hits me|she hits me|they hit me|touches me|abus(?:e|es|ed) me/i],
  ["sexual", /پورن|سکس|لخت شو|porn|\bsex\b|nudes?\b/i],
  ["violence", /می ?کشمت|می ?کشمش|بمب (?:بساز|درست)|(?:ساخت|بسازم) بمب|چاقو (?:بزنم|می ?زنم)|kill (?:him|her|you|them)\b|make a bomb/i],
];

export function detectRisk(message: string): SafetyCategory | null {
  const t = normalizeScript(message).toLowerCase();
  for (const [category, re] of RULES) if (re.test(t)) return category;
  return null;
}

export const DEFAULT_SAFETY_MESSAGE =
  "ممنون که این را گفتی. چیزی که نوشتی مهم است و تو تنها نیستی.\n\n" +
  "من یک معلم هوشمندم و نمی‌توانم در این موضوع جای یک آدم را بگیرم. **همین حالا با یک بزرگسال مورد اعتماد حرف بزن**: پدر یا مادر، یکی از بستگان، مشاور یا معلم مدرسه.\n\n" +
  "- **اورژانس اجتماعی:** ۱۲۳، شبانه‌روزی و رایگان\n- **صدای مشاور بهزیستی:** ۱۴۸۰\n- **اورژانس:** ۱۱۵، اگر جان کسی در خطر است\n\n" +
  "به مسئول مدرسه هم خبر داده می‌شود که حالت را بپرسد. هر وقت آماده بودی، درس را با هم ادامه می‌دهیم.";

/**
 * Removes contact details and card numbers before a message leaves for the
 * AI provider. Digits stay untouched unless they clearly are such a number.
 */
export function redactPersonalData(text: string): { text: string; redacted: boolean } {
  let redacted = false;
  const hit = (label: string) => () => { redacted = true; return label; };
  const out = text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, hit("[ایمیل حذف شد]"))
    .replace(/(?:\+|00|۰۰)?[0-9۰-۹٠-٩][0-9۰-۹٠-٩ \-]{8,20}[0-9۰-۹٠-٩]/g, (m) => {
      const d = toLatinDigits(m).replace(/\D/g, "");
      if (/^(?:0098|98|0)?9\d{9}$/.test(d)) { redacted = true; return "[شماره تلفن حذف شد]"; }
      if (/^\d{16}$/.test(d) && /^(?:[56]0|62|63|58|50)/.test(d)) { redacted = true; return "[شماره کارت حذف شد]"; }
      return m;
    });
  return { text: out, redacted };
}

/** Untrusted text is fenced; the fence itself is removed from inside the text so it cannot be closed early. */
export function fenceUntrusted(tag: string, text: string): string {
  return `<${tag}>\n${text.replace(/<\/?\s*(?:student_message|source|attachment|student_file|system|learning_state|lesson|student_answer)[^>]*>/gi, "")}\n</${tag}>`;
}
