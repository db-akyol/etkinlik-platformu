/**
 * Wording for the category pages (app/(public)/kategori/[slug]).
 *
 * Each page targets the search people actually type ("diyarbakır konser",
 * "diyarbakır tiyatro"), so the heading, <title> and intro name the city and
 * the kind of event in natural Turkish rather than "Diyarbakır Konser
 * etkinlikleri". Categories without an entry here (a new one a scraper
 * creates) get a generic but still correct wording.
 *
 * A title is one phrase, with no dash or colon in it. "Diyarbakır
 * Konserleri — Yaklaşan Konser Takvimi" appeared in Google as just "Yaklaşan
 * Konser Takvimi": it drops a short opening part it takes for a site name,
 * and the city went with it.
 */

export type CategoryPageCopy = {
  /** The H1. */
  heading: string;
  /** The <title>, before the layout's " | Diyarbakır Etkinlik". */
  title: string;
  /** Meta description, and the intro under the H1. */
  description: string;
};

const UPDATE_NOTE = "Liste günde iki kez güncellenir.";

const COPY: Record<string, { heading: string; title: string; lead: string }> = {
  konser: {
    heading: "Diyarbakır konserleri",
    title: "Diyarbakır Konserleri ve {ay} Konser Takvimi",
    lead: "Diyarbakır'daki yaklaşan konserler: tarih, mekân, fiyat ve bilet bağlantılarıyla.",
  },
  tiyatro: {
    heading: "Diyarbakır tiyatro oyunları",
    title: "Diyarbakır Tiyatro Oyunları ve {ay} Tiyatro Takvimi",
    lead: "Diyarbakır'da sahnelenecek tiyatro oyunları ve seansları: tarih, mekân, fiyat ve bilet bağlantılarıyla.",
  },
  "stand-up": {
    heading: "Diyarbakır stand-up gösterileri",
    title: "Diyarbakır'da Yaklaşan Stand-up Gösterileri",
    lead: "Diyarbakır'daki yaklaşan stand-up gösterileri: tarih, mekân, fiyat ve bilet bağlantılarıyla.",
  },
  atolye: {
    heading: "Diyarbakır atölyeleri",
    title: "Diyarbakır'da Yaklaşan Atölyeler ve Kurslar",
    lead: "Diyarbakır'daki yaklaşan atölyeler: tarih, mekân, fiyat ve kayıt bağlantılarıyla.",
  },
  spor: {
    heading: "Diyarbakır spor etkinlikleri",
    title: "Diyarbakır'da Yaklaşan Maçlar ve Spor Etkinlikleri",
    lead: "Diyarbakır'daki yaklaşan spor etkinlikleri: tarih, mekân, fiyat ve bilet bağlantılarıyla.",
  },
  seminer: {
    heading: "Diyarbakır seminer ve söyleşileri",
    title: "Diyarbakır'da {ay} Seminer ve Söyleşileri",
    lead: "Diyarbakır'daki yaklaşan seminerler, söyleşiler ve konferanslar: tarih, saat ve mekân bilgileriyle.",
  },
  fuar: {
    heading: "Diyarbakır fuarları",
    title: "Diyarbakır'da Yaklaşan Fuarlar ve Sergiler",
    lead: "Diyarbakır'daki yaklaşan fuarlar: tarih, mekân ve ayrıntılarıyla.",
  },
};

/**
 * "{ay}" in a title becomes the current month ("Aralık 2026"): people search
 * "diyarbakır konser takvimi" and "aralık konserleri", and a dated title
 * also reads as current in the results.
 */
export function categoryPageCopy(slug: string, name: string, now: Date = new Date()): CategoryPageCopy {
  const month = new Intl.DateTimeFormat("tr-TR", { month: "long", year: "numeric", timeZone: "Europe/Istanbul" }).format(now);
  const known = COPY[slug];
  if (known) {
    return { heading: known.heading, title: known.title.replace("{ay}", month), description: `${known.lead} ${UPDATE_NOTE}` };
  }
  return {
    heading: `Diyarbakır'da ${name.toLocaleLowerCase("tr-TR")} etkinlikleri`,
    title: `Diyarbakır ${name} Etkinlikleri`,
    description: `Diyarbakır'daki yaklaşan ${name.toLocaleLowerCase("tr-TR")} etkinlikleri: tarih, mekân, fiyat ve bilet bağlantılarıyla. ${UPDATE_NOTE}`,
  };
}
