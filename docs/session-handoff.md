# Oturum Özeti — Diyarbakır Etkinlik Platformu

Bu dosya, projenin **şu anki durumunu** anlatır: projeye yeni katılan ya
da aradan zaman geçtikten sonra dönen biri işi kaldığı yerden devam
ettirebilsin diye. Projenin orijinal planı için
[`docs/plan.md`](./plan.md); scraper'ların ayrıntısı için
[`scripts/scrapers/README.md`](../scripts/scrapers/README.md).

**Son güncelleme:** 2026-12-30 — Aralık ayında eklenenler "Şu an ne
çalışıyor" altında: Instagram gönderi üreticisi (karusel + Reels; hafta
sonu, ücretsiz etkinlikler, maç günü, özel günler), Dicle Üniversitesi'nin
yerel bilgisayardan çekilmesi, ulaşılamayan kaynak bildirimi, mekân
sayfalarının arama açıklamaları, arama etiketlerinin `<head>`'e alınması
(Google canonical'ı hiç görmüyordu, aşağıya bakın), sitenin Instagram
hesabına bağlanması, tarama saatinin saat başından kaydırılması ve
kaynağın listeden çıkardığı seansların bulunup silinmesi. 30 Aralık'ta
eklenenler: Bubilet'in GitHub'ı reddetmesinin "ulaşılamadı" sayılması,
kaynakların birbirinin bilgisini silmemesi (fiyat, mekân, bitiş saati,
bilet bağlantısı), Biletinial'da salonun etkinliğin kendi sayfasından
okunması, önbelleğe bir saatlik yaş sınırı ve Instagram'dan eklemede
isteğe günün tarihinin konması.

## Tasarım ("Uygulama gibi", 2026-09-27; `main`'de ve canlıda)

Proje sahibi üç yönün görsel taslağından "Uygulama gibi"yi, mevcut Dicle
paletiyle seçti. Yereldeki `tasarim/uygulama-gibi` dalı eski çalışma
dalıdır; güncel kod `main`'dedir.

- **Düzen:** masaüstünde solda sabit panel (`components/CalendarPanel.tsx`
  takvim + `components/ListingFilters.tsx` kategori/fiyat), sağda günlere
  ayrılmış liste. Telefonda gün şeridi, kategori çipleri ve alt menü
  (`components/AppNav.tsx`). Arama başlıkta (`components/HeaderSearch.tsx`).
  Yeni `/hesap` sayfası.
- **URL parametreleri:** `q`, `kategori`, `gun` (YYYY-MM-DD), `fiyat`
  (`ucretsiz` | `300`), `gorunum=harita`. Eski `?tarih=` (Bugün/Bu hafta/Bu
  ay) kaldırıldı, yerini takvim aldı.
- **Seans gruplama:** aynı başlık + aynı mekân = tek kart ("2 seans").
  Sadece gösterim; veritabanı satırları ayrı kalıyor. `lib/event-groups.ts`.
  Detay sayfası diğer seansları listeliyor. Scraper'ın dedup'ıyla karıştırmayın.
- **Görsel:** fontlar Figtree (gövde) + Bricolage Grotesque (başlıklar),
  ikisi de `latin-ext` ile. Nötr renkler Dicle'ye doğru hafif kaydırıldı,
  yeni `--muted`, `--color-dicle-soft`, `--color-free` token'ları var.
  Kartlar dikey poster (4:5) ve köşede takvim yaprağı tarih damgası taşıyor.
  Logo: plaka kodu "21" yazan takvim yaprağı.
- **Görünüm başlıkları:** "Hep Yek - İSTANBUL DT - 22.DOA" → "Hep Yek" +
  "İstanbul Devlet Tiyatrosu" (`splitEventTitle`, sadece gösterim).
- **Tüm günler görünümü:** gün başına başlık yerine bölümler: Bugün,
  Yarın, Bu hafta, Gelecek hafta, sonra ay ay (`listingSection`,
  `lib/format-event.ts`). Günlerin çoğunda 1-2 etkinlik olduğu için gün
  başlıkları sayfayı başlık yığınına çeviriyordu. Bugün/Yarın dışındaki
  kartlar tarihi afişteki takvim yaprağında, gün adını metinde gösterir.
- **Detay sayfası (telefon):** küçük afiş başlığın yanında; tarih, fiyat
  ve bilet düğmesi ilk ekranda.
- **Bozuk afiş:** `components/PosterImage.tsx` yüklenemeyen görselin
  yerine kategori adlı bir kutu gösterir.
- **bubilet afişleri (çözüldü):** `www.bubilet.com.tr/files/...` CDN'e
  yönlendiriyor ve o yönlendirme `Cross-Origin-Resource-Policy:
  same-origin` taşıyordu (`ERR_BLOCKED_BY_RESPONSE.NotSameOrigin`).
  `bubilet_fetch.py` artık doğrudan `cdn.bubilet.com.tr` adresini ve dikey
  afişi (`dikeyResim`) yazıyor; mevcut satırlar bir sonraki scrape'te
  güncellenir.
- **Fiyat:** boş fiyat artık "Ücretsiz" sayılmıyor, "bilinmiyor" demek
  (kartta gösterilmez, detayda "Kaynakta belirtilmemiş"). Kaynak ücretsiz
  diyorsa scraper'lar (bubilet `is_free`, belediye `isFree`) "Ücretsiz"
  yazar; admin de elle "Ücretsiz" yazar. Eskiden detay sayfası
  yüklenemeyen stand-up ve sirk gösterileri "Ücretsiz" görünüyordu.
- **Neden taslak önce:** 2026-09-16'daki "Kara Amid" tasarımı plan
  onayından sonra kodlanıp tamamen reddedilmişti. Bu sefer önce görsel
  taslak gösterildi, seçilen yön öyle uygulandı.

---

## Tek cümlede

Diyarbakır etkinliklerini altı kaynaktan otomatik toplayan, Vercel'de canlı
çalışan bir Next.js + Supabase PWA'sı. **Scraper asıl veri kaynağıdır**;
manuel giriş sadece ulaşılamayan etkinlikler için yedektir.

## Şu an ne çalışıyor

- **Public site** (`app/(public)/`) — ana sayfa (kategori/tarih/metin
  filtreleri, liste ve harita görünümü), etkinlik detayı, giriş/kayıt,
  favoriler. Sadece `status='approved'` kayıtlar görünür.
- **Admin panel** (`app/admin/`) — manuel etkinlik ekleme/düzenleme,
  onayla/reddet. `middleware.ts` + `admin_users` allowlist'i ile korunuyor.
- **Altı scraper**, günde 2 kez GitHub Actions cron'u ile (sayılar
  2026-12-30 çalıştırmasından; sitede o gün 98 yaklaşan etkinlik vardı):
  - `biletinial.com` — 73 seans
  - `biletix.com` — 24 etkinlik
  - `diyarbakir.bel.tr` (Büyükşehir Belediyesi) — 8 seans (hepsi
    Biletinial'ın da sattığı Şehir Tiyatrosu oyunları)
  - `bubilet.com.tr` — 59 seans (30 Aralık 2026, dokuz kategoriden; 26-30
    Aralık arasında GitHub'ın sunucularını reddetti, aşağıda "Bubilet'in
    reddi"; Cloudflare bypass gerektiren tek kaynak, aşağıya bakın)
  - `tff.org` — Amedspor'un sıradaki maçları (aşağıya bakın)
  - Dicle Üniversitesi — 3 etkinlik (30 Aralık 2026; üçü de saati
    yazılmamış, iki günlük sempozyum). GitHub'dan ulaşılamıyor, yerelden
    çekiliyor (aşağıya bakın)
- **Tarama saatleri (2026-12-25).** `scrape.yml` artık `23 6,18 * * *`
  (Türkiye saatiyle 09:23 ve 21:23). Eski `0 6,18` zamanlamasında 17–23
  Aralık çalıştırmaları 3–8 saat geç başladı, 10–15 Aralık'ta günde iki
  yerine tek çalıştırma oldu. GitHub'ın kendi belgesi zamanlanmış işlerin
  yoğunlukta geciktiğini, en çok saat başlarında yığıldığını ve bazılarının
  hiç çalıştırılmadığını söylüyor; saat başından uzak bir dakika bu
  olasılığı azaltır, saati garanti etmez. Gerçek başlama saatlerine
  `gh run list --workflow scrape.yml --event schedule` ile bakılır. Depoda
  60 gün hiç hareket olmazsa GitHub zamanlanmış işleri kendiliğinden
  kapatır. **Kaydırma gecikmeyi azaltmadı (2026-12-30):** 26–29 Aralık'taki
  sekiz zamanlanmış çalıştırma 3 saat 46 dakika ile 10 saat 37 dakika
  arasında geç başladı (kaydırmadan önceki hafta 4,5–7,4 saat). Günde iki
  tarama yapılıyor ama saati belli değil; belli bir saatte tarama
  gerekirse iş akışı dışarıdan tetiklenmeli.
- **PWA katmanı** — manifest, service worker, offline sayfası.
- **Keşfedilebilirlik (2026-09-23)** — `app/sitemap.ts` (ana sayfa + tüm
  `approved` etkinlikler, `force-dynamic` çünkü scraper Next'i bypass ediyor),
  `app/robots.ts` (preview deploy'larda her şeyi `disallow` eder), kök
  layout'ta `metadataBase` + Open Graph/Twitter varsayılanları ve
  `public/og-default.png` (üreteci: `scripts/generate-icons.ts`). Kanonik URL
  `lib/site-url.ts`'ten gelir: `NEXT_PUBLIC_SITE_URL` → Vercel'in
  `VERCEL_PROJECT_PRODUCTION_URL`'i → localhost. **Dikkat:** Next metadata'yı
  *shallow* birleştirir — bir sayfa `openGraph` ya da `twitter` tanımlarsa
  kökündekini tamamen ezer. Bu yüzden detay sayfası ikisini de baştan yazar;
  `twitter` unutulduğunda her etkinlik X'te genel site başlığıyla
  paylaşılıyordu. Aynı sebeple kökte `canonical`/`og:url` **yok** (miras
  kalsaydı 150 etkinlik sayfası ana sayfanın kopyası ilan edilirdi).
- **Arama motoru (2026-10-20)** — etkinlik sayfalarının başlık ve
  açıklaması tarih, mekân ve şehri yazıyor; her sayfada schema.org
  `Event` JSON-LD var (Google'ın etkinlik listelerine girebilmesi için),
  ana sayfada `WebSite`. Hepsi `lib/event-seo.ts`'te ve test edildi. Bitmiş
  etkinlikler sitemap'te yok ve sayfaları `noindex` (link çalışmaya devam
  ediyor). Ana sayfanın H1'i "Diyarbakır etkinlikleri".
- **Kategori sayfaları (2026-10-21)** — `/kategori/<slug>` (örn.
  `/kategori/konser`), "diyarbakır konser" gibi aramalar için kendi başlığı,
  açıklaması ve canonical'ı var (metinler `lib/category-pages.ts`). Liste
  `components/EventListing.tsx`'te, ana sayfa ile ortak. `buildListingHref`
  kategoriyi yola koyar; eski `/?kategori=` linkleri `middleware.ts`'te 308
  ile yeni adrese gider (sayfa içinden `redirect()` yükleme ekranı yüzünden
  200 + meta refresh'e düşüyordu). Yaklaşan etkinliği olan kategoriler
  sitemap'te.
- **Bu hafta sonu (2026-10-24)** — `/bu-hafta-sonu`: cuma–pazar
  (hafta sonu başladıysa bugünden pazara), gün gün. Üst menüde ve telefonda
  gün şeridinde linki var, sitemap'te.
- **Amedspor (2026-10-24)** — `scripts/scrapers/amedspor-tff.ts` sıradaki 4
  maçı (iç saha + deplasman) tff.org'dan alır ve `matches` tablosuna yazar
  (migration `0005_amedspor_matches.sql` — canlıya elle uygulanmalı).
  Diyarbakır'daki iç saha maçları ayrıca "Spor" etkinliği olarak `events`'e
  girer; deplasman maçları girmez. Satırlar TFF maç adresiyle eşleşir, saat
  değişince yerinde güncellenir. 14 günden uzak maçlar "saat kesinleşmemiş"
  olarak işaretlenir (TFF uzak haftalara geçici saat koyuyor). Ana sayfada ve
  `/kategori/spor`'da `components/AmedsporBanner.tsx` sıradaki maçı geri
  sayımla gösterir (başladıktan sonra 2 saat "Maç başladı"); bilet düğmesi
  sadece iç saha maçlarında. Bilet linki Passo (`lib/amedspor.ts`'teki `PASSO_URL`, şimdilik
  ana sayfa; Amedspor'un Passo sayfası doğrulanınca oraya bağlanmalı).
  Passo Cloudflare arkasında, kazınmıyor.
- **Mekân sayfaları (2026-12-08)** — `/mekan/<slug>` ve `/mekanlar`. Slug
  sütunu yok, mekân adından türetiliyor (`lib/venue-pages.ts`): şehir ön eki
  atılır, DT/KKM açılır; kaynakların çok farklı yazdığı büyük mekânlar
  `KNOWN_VENUES` ile tek sayfada toplanır (Sezai Karakoç dört ayrı yazımla
  geliyordu). Belediyenin aynı binaya verdiği ad ("Çand Amed Kültür ve
  Kongre Merkezi") 30 Aralık'tan beri Sezai Karakoç sayfasında, satıcıların
  kullandığı adla (proje sahibinin kararı): kartlar, sayfa başlıkları,
  yapısal veri ve gönderiler bu adı gösterir, arama iki adla da bulur
  (`matchesSearch`, `lib/event-filters.ts`). Etkinliğin kendi sayfasındaki
  "Mekan" satırı mekânı kaynağın yazdığı gibi gösterir (hangi salon, hangi
  sahne olduğu orada yazar); yalnızca başka bir ad ya da yazım hatası
  taşıyan yazımlarda mekânın adını gösterir (`KNOWN_VENUES`'ta `replaced`
  işaretli anahtarlar: `cand-amed`, `candamed`, `moderm`;
  `eventPageVenueName`). İşaretli anahtar tabloda mekânın kendi
  anahtarından önce durur, yoksa iki adı birden taşıyan yazım
  ("ÇANDAMED/SEZAİ KARAKOÇ …") olduğu gibi görünür. Belediyenin adı sitede
  yalnızca Sezai Karakoç sayfasında geçer: "Belediye duyurularında Çand
  Amed Kültür ve Kongre Merkezi olarak geçer." satırı ve yapısal verideki
  `alternateName` (`OTHER_NAMES`, `venueOtherName`; proje sahibinin
  kararı, o adla arayan da sayfayı bulsun diye). Site araması salondaki
  bütün etkinlikleri bu adla da bulur. Bir yazım başka sayfaya katılınca
  eski adresi boşta kalır; bilinen bir mekânın anahtarını taşıyan eski
  adres o mekânın sayfasına 308 ile yönlenir (`movedVenueSlug`,
  `middleware.ts`; sayfa kendisi yönlendiremez, aşağıda "404 değil 200").
  Yaklaşan etkinliği olmayan mekân `noindex` ve sitemap dışı.
  Sayfa altına site bağlantıları (footer) eklendi. Konser/tiyatro başlıkları
  içinde bulunulan ayı taşıyor (`{ay}`, `lib/category-pages.ts`).
- **Dicle Üniversitesi (2026-12-08)** — `scripts/scrapers/dicle-universitesi.ts`,
  üniversite sitesinin kendi JSON servisinden. Tarih gün olarak geliyor; saat
  ve salon elle yazılmış metinden okunuyor ("Saat: 13.00 / Yer: …"). Saati
  yazmayan etkinlikler (çok günlü sempozyumlar) 30 Aralık 2026'ya kadar
  alınmıyordu; artık günleriyle alınıyor, saat uydurulmuyor (hemen aşağıda
  "Saati olmayan etkinlikler"). Fiyat bilinmiyor olarak kalıyor. Konuşmalar
  ve sempozyumlar "Seminer" kategorisine giriyor; tüm salonlar tek mekân
  sayfasında (`/mekan/dicle-universitesi`).
- **Saati olmayan etkinlikler (2026-12-30).** Proje sahibi kaynakların
  listelediği her şeyi istedi; dışarıda kalan tek şey üniversitenin saat
  yazmadığı üç sempozyumuydu (Biletix'in tarihsiz dört kaydı turne başlığı,
  seansları zaten geliyor; Bubilet'in dokuz kategorisinin hepsi isteniyor).
  Böyle bir etkinlik ilk gününün 00:00'ından son gününün 23:59'una kadar
  (İstanbul saati) saklanıyor ve onu belli eden de bu ikili
  (`lib/day-events.ts`); yeni sütun yok, admin formundan bu iki saatle
  girilen etkinlik de öyle sayılır. Site hiçbir yerde "00:00" yazmıyor:
  kartta günler ("29 – 30 Nisan"; tek günlükse gün adı, "Bugün"/"Yarın",
  gün başlığının altında "Saat belirtilmemiş"), etkinlik sayfasında günler
  ve "Saat kaynakta belirtilmemiş", sayfa başlığı ile açıklamada günler,
  yapısal veride saatsiz tarih. Etkinlik her gününde var sayılıyor: liste
  onu son günü bitene kadar tutuyor (`getUpcomingEvents` + `isStillUpcoming`),
  takvimden seçilen gün onu buluyor, "Bu hafta sonu" sayfası ve Instagram
  gönderisi kapsadığı her günün altında saatsiz yazıyor. Ayrıştırıcıda son
  gün API'nin bitiş tarihi; metin aynı gün başlayan bir aralık yazıyorsa
  metninki ("6–7 Mayıs 2027", API 8 Mayıs diyordu). Yazma tarafında iki
  kural: saatsiz kayıt, aynı gün başka kaynağın saat verdiği satırı bulursa
  o saate ve bağlantıya dokunmaz; saatli kayıt saatsiz satırı bulursa saati
  yazar, 23:59 işareti silinir. Üniversitenin satırı önce kendi sayfasıyla
  aranır (`pageIsTheEvent`): sonradan saat eklenirse ya da günler değişirse
  aynı satır güncellenir, ikinci kart açılmaz. İlk çalıştırma 30 Aralık
  22:57: Dilbilim Kurultayı (29-30 Nisan 2027), Tuna'dan Dicle'ye
  Sempozyumu (6-7 Mayıs 2027), Mimarlık Sempozyumu (14-15 Ekim 2027).
  Bilinen sınırlar: çok günlü saatsiz bir etkinliğin ikinci gününe başka
  kaynaktan saatli kayıt gelirse ayrı satır olur; admin listesinin
  "yaklaşan" süzgeci ve favorilerin sırası başlangıca bakar; üniversitenin
  satırları kendiliğinden kaldırılmaz (aşağıda "Kaynağın listeden
  çıkardığı seanslar").
- **Anasayfanın giriş paragrafı kaldırıldı (2026-12-30).** Başlığın
  altındaki iki cümle (sitenin ne listelediği ve kaynakları) proje sahibinin
  isteğiyle çıkarıldı. Kategori sayfalarındaki paragraf duruyor
  (`lib/category-pages.ts`); sayfanın meta açıklaması değişmedi.
- **Dicle'ye yalnızca Türkiye'den ulaşılıyor (2026-12-18).** Üniversitenin
  sitesi yurt dışından gelen bağlantıları yanıtsız bırakıyor (11 Aralık'tan
  beri GitHub'ın sunucularından zaman aşımı; Türkiye'den 1 saniyenin altında
  yanıt veriyor). Şimdilik proje sahibinin bilgisayarında günlük bir Windows
  zamanlanmış görevi ("Diyarbakir Etkinlik - Dicle", 12:30) aynı scraper'ı
  canlı veritabanına karşı çalıştırıyor; betiği ve anahtar dosyası depoda
  değil (`scripts/local/`, `.env.scrape.local`). GitHub'daki çalıştırma bu
  kaynağı "ulaşılamadı" diye geçiyor, hata saymıyor. Scraper ayrıca
  `SCRAPE_TR_PROXY_URL` verilirse Türkiye'deki bir vekil sunucudan çıkabiliyor
  (`scripts/scrapers/lib/proxy-fetch.ts`); şu an tanımlı değil. Üniversite
  engeli kaldırırsa zamanlanmış görev silinebilir.
- **Kaynağın listeden çıkardığı seanslar (2026-12-25).** Bir kaynak bir
  oyunu başka güne aldığında ya da iptal ettiğinde yeni seansı listeler,
  eskisini listeden düşürür; scraper yalnızca gördüğünü yazdığı için eski
  seans sitede kalıyordu. 25 Aralık'ta Biletinial'dan gelen 59 yaklaşan
  kaydın 8'i böyleydi (örn. "Pinokyo" 3 Ocak'tan 17 Ocak'a alınmış, ikisi
  de listeleniyordu); Biletix'in iptal ettiği bir stand-up gösterisi de
  sitede duruyordu. Tarama artık her çalıştırmanın sonunda, hiçbir
  kaynağın bu çalıştırmada yazmadığı yaklaşan kayıtları buluyor
  (`lib/withdrawn.ts`), çalıştırmaya uyarı olarak yazıyor ("No longer
  listed by their source", her satırda kaydın kimliği ve kaynak adresi) ve
  zamanı gelenleri **siliyor** (proje sahibinin kararı, 2026-12-25).
  O gün raporlanan dokuz kayıt (Biletinial'dan sekiz seans ve Biletix'in
  iptal ettiği gösteri) kaynakların kendi sayfalarından doğrulandıktan sonra
  `remove` girdisiyle silindi. Beklemeli (kendiliğinden) silme ilk kez
  26 Aralık'taki zamanlanmış çalıştırmada (13:29 UTC) görüldü: 25 Aralık
  gecesi işaretlenen üç Bubilet kaydı ("Jurnal" 19 Şubat, "Karlar Ülkesi
  Gizemli Orman" ve "Fehim Paşa Konağı" 21 Şubat) silindi.
  - **Ne zaman silinir:** bir kayıt, aralarında en az 6 saat olan art arda
    iki çalıştırmada da eksikse (`planRemoval`). Tek seferlik eksik yanıt
    ya da dakikalar arayla elle başlatılan iki çalıştırma kayıt sildirmez.
    Arada bir çalıştırma kaydı yeniden görürse ya da kaynağı
    değerlendiremezse sayım baştan başlar. İlk eksilme zamanları
    `.scrape-state.json` içinde (`withdrawnSince`) çalıştırmadan
    çalıştırmaya taşınır; yerel çalıştırmada bu dosya olmadığı için yerelde
    kendiliğinden silme olmaz.
  - **Beklemeden silmek:** "Scrape events" iş akışını elle başlatırken
    `remove` girdisine kayıt kimlikleri yazılır (önceki çalıştırmanın
    raporundan). Yalnızca o çalıştırmanın da eksik bulduğu kayıtlar
    silinir; kimlik yazmak tek başına hiçbir şeyi silmez.
  - **Kapatmak:** `scrape.yml` içindeki `REMOVE_WITHDRAWN: "true"` satırı
    `"false"` yapılırsa yalnızca raporlamaya dönülür.
  - **Neden silme, gizleme değil:** `rejected` yapılan satır, kaynak aynı
    seansı yeniden listelese de geri gelmez (güncelleme `status`'a
    dokunmaz); silinen satır yeniden yazılır. Silinen kaydın favorileri de
    silinir (`on delete cascade`). Silme yalnızca hâlâ `scraped`,
    `approved` ve başlamamış kayıtlara uygulanır (`lib/remove-events.ts`).
    Silme başarısız olursa çalıştırma kırmızı biter.
  - **Hangi kaynaklar:** yalnızca o çalıştırmada hatasız ve eksiksiz yanıt
    veren, `run-all.ts`'te `judged` ile işaretli kaynaklar. **Biletinial**
    her seansı ayrı listeler: yazılmayan seans eksik sayılır.
    **Biletix**'te her etkinliğin tek tarihi saklanır: yalnızca sayfası
    listeden tamamen çıkmış etkinlik eksik sayılır (başka güne alınan
    yakalanmaz). **Bubilet** bunun tersi: gösterdiği her etkinliğin bütün
    tarihleri okunur, bu yüzden sayfası hâlâ listelenen bir etkinliğin
    yazılmayan seansı eksik sayılır (başka güne alınan yakalanır); sayfası
    hiç listelenmeyen etkinlik sayılmaz. Bu iki ayrım `run-all.ts`'te
    `everySession` ve `wholeListing` ile yazılı.
  - **Bubilet'te eksik kalan:** `bubilet_fetch.py` reddedilen kategoriyi
    atlayıp kalanını saklıyor (30 Aralık'tan beri hangi kategorilerin
    reddedildiğini de yazıyor ve çalıştırma uyarı taşıyor), yani hatasız
    biten bir çalıştırma listenin bir kısmını görmemiş olabilir. Bu yüzden
    Bubilet'in listesinden tamamen çıkan (iptal edilen) etkinlik
    yakalanmıyor (`wholeListing: false`). Önceden her etkinliğin
    yalnızca ilk tarihi (`dates[0]`) saklanıyordu; 25 Aralık'ta üç kaydın
    başka güne alındığı Bubilet'in kendi sayfalarından doğrulandı ("Jurnal"
    19 Şubat → 10 Ocak; "Karlar Ülkesi Gizemli Orman" ve "Fehim Paşa
    Konağı" 21 Şubat → 20 Şubat), yeni gün eskisinin yanına yazılmıştı.
    Artık her tarih ayrı seans olarak saklanıyor (`sessionDates`,
    `bubilet.ts`); o günkü kayıtta birden çok tarihi olan tek etkinlik
    "Çocuk Sirki" idi (27 Aralık 11:30, 13:30, 15:30) ve Bubilet'in
    sayfasındaki seanslarla birebir tutuyordu. Mekânlarından biri başka
    ildeyse yalnızca ilk tarih alınır (hangi tarihin hangi mekâna ait
    olduğu veride yok). Her çalıştırma birden çok tarihi olan etkinlikleri
    kaydına yazar.
  - Belediye (sayfası yalnızca son kayıtları gösteriyor), TFF (satırlarını
    kendisi güncelliyor) ve Dicle (başka yerden çekiliyor) da
    değerlendirilmez.
  - Bir kaynağın kayıtlarının dörtte birinden (en az üç) fazlası birden
    eksikse etkinliklerden değil yanıttan şüphelenilir; hiçbiri raporlanmaz
    ve silinmez. İki kaynağın ortak sattığı etkinlik tek satırdır; biri
    listelemeye devam ediyorsa eksik sayılmaz.
  - Uyarılar ve silme bildirimi e-posta göndermez; ne silindiğini görmek
    için çalıştırmanın sayfasına ("Removed: no longer listed by their
    source") bakmak gerekir.
- **Ulaşılamayan kaynak bildirimi (2026-12).** Bir kaynağa ağ düzeyinde
  ulaşılamazsa çalıştırma başarısız sayılmıyor; art arda kaç kez olduğu
  sayılıyor ve kalıcı bir kesinti bir kez, sonra haftada bir bildiriliyor:
  art arda dördüncü çalıştırma kırmızı biter, sonra her 14 çalıştırmada bir
  (`trackUnreachable`, `run-all.ts`; sayım `.scrape-state.json` ile
  çalıştırmadan çalıştırmaya taşınır). Sayfa yapısı değişip sıfır etkinlik
  dönmesi ise hâlâ hata. Başka bir makinenin de okuduğu kaynak
  (`readElsewhere`: Dicle) 30 Aralık'tan beri bu sayımın dışında:
  GitHub'dan ulaşılamaması bir şey kaybettirmiyor, ama haftada bir boşuna
  hata e-postası gönderiyordu.
- **Bubilet'in reddi (2026-12-26 - 2026-12-30, bitti).** Aşağısı o
  günlerde yazıldığı gibi duruyor; nasıl bittiği sonunda. Bubilet 26 Aralık
  akşamından (22:09 UTC çalıştırması) beri GitHub'ın sunucularından gelen
  her isteğe HTTP 403 veriyor. Reddeden Bubilet'in kendi sunucusu değil,
  önündeki Cloudflare: betik 30 Aralık'tan beri reddin ne dediğini de
  yazıyor (`describe_refusal`, kayıtta `refusal:` satırı) ve o günkü
  çalıştırmada dört kategorinin dördüne de Cloudflare'ın engel sayfası
  döndü ("Attention Required! | Cloudflare", "Sorry, you have been
  blocked", `cf-mitigated` başlığı yok). Yani bu çözülüp geçilen bir
  doğrulama sayfası değil, düz engel; beklemek ya da yeniden denemek
  sonucu değiştirmez. Aynı gün başka bir ağdan gönderilen düz bir istek de
  aynı sayfayı aldı (API, şehir sayfası ve `robots.txt`), tarayıcı ise
  siteyi açabiliyordu. 26 Aralık'ta neyin değiştiği dışarıdan görünmüyor;
  engelin betiğin çalıştığı ağa mı istemcinin kendisine mi bağlı olduğu da
  ayırt edilmedi. Betik reddedilen kategoriyi boş sayıyordu;
  tarama bunu "sayfa yapısı değişmiş" diye okuyup 29 Aralık'a kadar her
  seferinde kırmızı bitti. 30 Aralık'tan beri bütün kategoriler
  reddedilirse kaynak "ulaşılamadı" sayılıyor (`refusalOf`, `bubilet.ts`):
  yukarıdaki sayım geçerli, yani bu sürdükçe önce bir kez (30 Aralık'ta
  sayı 3'tü, sıradaki çalıştırmada), sonra haftada bir hata e-postası
  gelir. Bir kısmı reddedilirse kalanı saklanır ve çalıştırma uyarı taşır.
  Bubilet'ten gelen yaklaşan kayıtlar (30 Aralık'ta 98'in 14'ü, bağlantısı
  Bubilet olanlar) 26 Aralık 13:29 UTC'den beri tazelenmiyor: saati ya da
  fiyatı değişirse sitede eski hâli kalır, iptal edilirse silinmez (kaynak
  değerlendirilemiyor). İki satıcının da sattığı etkinlikte ise öbür
  satıcının saati ve bağlantısı görünür: 30 Aralık'ta Holly Stone'un iki
  etkinliğinde Biletix ile Bubilet bir saat farklı yazıyordu (31 Aralık "DJ
  Leila & DJ Rio": 21:00 ve 22:00; 9 Ocak "İrem Derici": 22:00 ve 21:00),
  site Biletix'inkini gösteriyordu; mekânın kendi duyurusunda saat yok.
  Aynı akşam Bubilet'in tarayıcıda açılan Diyarbakır sayfalarında (şehir
  sayfası ve kategori sayfaları) 58 etkinlik vardı. 53'ü sitedeydi (51'i
  aynı gün ve saatle, ikisi yukarıdaki saat farkıyla), beşi yoktu: 8 Mayıs
  "Wegh" ve 9 Nisan "Bayhan" (Holly Stone; Bubilet'e 26 Aralık'tan sonra
  eklenmişler), 23 Ocak "Akın Aslan" ve 29 Ocak "Cüneyt Nergiz" (Mordem),
  2 Şubat "Aşkım Kapışmak - Tek Hücreliler" (Sezai Karakoç). Son üçü o gün
  giderilen kategori eksiğinden (aşağıda). Aynı akşam proje sahibi betiğin
  isteği gönderen kısmını kendisi değiştirdi ve betiği kendi bilgisayarında
  çalıştırdı (18:08 UTC): dokuz kategorinin dokuzu yanıt verdi; betiğin
  başka şehirde saydığı beş kayıt ayıklanınca 58 etkinlik (59 seans) kaldı,
  elle okunan 58'le aynı liste. Sitenin kendi eşlemesinden geçirilince 52
  seans sitedekiyle aynı gün ve saatte, ikisi yukarıdaki saat farkıyla, beşi
  yeni çıktı; sitede Bubilet bağlantısı taşıyan 14 kaydın 14'ü de listedeydi
  (ilk başarılı taramada kaldırılacak kayıt yok). Değişiklik aynı akşam
  depoya girdi (`e654258`) ve 18:30 UTC'deki tarama GitHub'ın
  sunucularından da yanıt aldı: 59 seansın 53'ü var olan kayda yazıldı,
  altısı yeni kayıt oldu. Beşi beklenen yeni etkinliklerdi; altıncısı
  sitede başka adla duran bir gösterinin ikinci kaydıydı ve o akşam silindi
  (aşağıda "Dedup ve moderasyon", "tek sanatçı, iki ad"). İki satıcının da
  sattığı etkinlikler o taramadan beri yine Bubilet'in saatini ve
  bağlantısını gösteriyor (son yazan kaynak): 31 Aralık "DJ Leila & DJ Rio"
  22:00, 9 Ocak "İrem Derici" 21:00. Engel yeniden gelirse taramanın
  kaydındaki `refusal:` satırı ne döndüğünü söyler.
- **Her kategoriden etkinlik (2026-12-30).** Proje sahibi şehirdeki her tür
  etkinliğin sitede olmasını istedi; kaynaklar buna göre gözden geçirildi.
  Biletinial (şehrin bütün listesi), Biletix (şehir araması) ve belediye
  (etkinlik sayfası) zaten kategoriye bakmadan her şeyi alıyor. Eksik
  Bubilet'teydi: `bubilet_fetch.py` yalnızca dört etiketi istiyordu (Konser
  2, Tiyatro 1, Workshop 50, Spor 37), şehir sayfasındaki öbür beşini
  istemiyordu (Stand Up 40, Çocuk Aktiviteleri 16, Elektronik Müzik 36,
  Festival 3, Eğlence 338; numaralar sayfanın kendi verisinden). O gün
  Stand Up'taki 9 etkinliğin 8'i ve Çocuk Aktiviteleri'ndeki 5'in 4'ü başka
  kategoride yoktu; dokuzu öbür satıcılardan geldiği için sitedeydi, üç
  stand-up yalnızca Bubilet'te satılıyordu. Artık dokuz etiketin dokuzu
  isteniyor (`TAG_TO_CATEGORY`); Bubilet yanıt vermeye başladığında gelirler.
  Stand-up ve çocuk gösterileri öbür satıcılardaki gibi "Tiyatro"ya,
  elektronik müzik "Konser"e yazılıyor; "Festival" ve "Eğlence" ilk
  etkinlikleriyle kendi kategorilerini açar. Birden çok etikette duran
  etkinlik listedeki ilk etiketi alır.
  Kategorisi olmayan etkinlik ana sayfada, mekân sayfasında ve aramada
  görünür ama hiçbir kategori sayfasında çıkmaz. 30 Aralık'ta sitedeki 77
  kartın hepsinin kategorisi vardı (25 Konser, 51 Tiyatro, 1 Spor).
  Belediyenin kendi kategorilerinden üçü eşlenmemişti: konserleri,
  film gösterimleri (12-13 Aralık'taki beş film) ve söyleşileri kategorisiz
  kalıyordu. Artık altısı da eşleniyor (`CATEGORY_MAP`,
  `diyarbakir-belediye.ts`): film gösterimi ilk etkinliğiyle kendi
  kategorisini açar, söyleşi sayfası zaten onlar için yazılmış olan
  "Seminer"e gider. Bilerek kategorisiz bırakılanlar: Biletix'in FAMILY ve
  OTHER grupları (fazla karışık) ve bir kaynağın sonradan eklediği,
  eşlemede olmayan etiketler.
- **Bubilet'in fiyat yerine yazdığı sayı (2026-12-30).** O günkü 58
  etkinliğin birinde ("Bayhan Konseri", 9 Nisan) iki fiyat alanı da 99999
  geldi; öbür 57'nin en pahalısı 5.000 TL'ydi. Sayının Bubilet tarafında ne
  anlama geldiği belli değil (satışa açılmamış ya da tükenmiş olabilir).
  `bubilet.ts` 99.999 ve üstünü fiyat verilmemiş sayıyor (`NO_PRICE_FROM`):
  etkinlik yine listelenir, fiyatı yazılmaz; aynı kayda başka bir satıcının
  yazdığı fiyat yerinde kalır.
- **Kaynaklar birbirinin bilgisini silmiyor (2026-12-30).** Bir etkinliği
  listeleyen her kaynak aynı satırı yazar; `run-all.ts`'teki sırayla son
  yazan kazanır. Güncelleme eskiden boş alanları da yazıyordu: belediye
  oyunlarını fiyatsız, mekânsız ve bitiş saatsiz listeliyor ve bilet
  satıcısından sonra çalışıyor, her taramanın sonunda "Tartuffe" fiyatsız
  kalıyor, mekânı "Diyarbakır" görünüyordu. Güncelleme artık yalnızca kaynağın
  söylediğini yazar (`upsert-event.ts`); tek istisna bitiş saati: satır
  başka bir saatte bulunduysa eski bitiş boşaltılır.
  **Bağlantı** için ayrı kural var, çünkü satırın bağlantısı etkinlik
  sayfasındaki "Bilet ve ayrıntılar" düğmesidir. Belediyenin etkinlik
  sayfasında bilet bağlantısı yok, ama son yazan o olduğu için
  Biletinial'ın sattığı sekiz Şehir Tiyatrosu seansının düğmesi oraya
  gidiyordu. Bilet satmayan kaynak (`DETAILS_ONLY_HOSTS`: belediye,
  üniversite), satırı kendi saatinde bulduysa ve satırın bağlantısını aynı
  çalıştırmada daha önce başka bir kaynak listelediyse o bağlantıyı
  bırakır. Bunun için belediye `run-all.ts`'te satıcılardan sonra
  çalışmalı. Satıcı etkinliği listeden çıkardıysa ya da o çalıştırmada
  okunamadıysa bağlantı belediyeninkine döner. İki kaynak saatte
  anlaşamıyorsa (satır başka bir saatte bulunduysa) eskisi gibi belediyenin
  saati ve bağlantısı yazılır: bağlantı ile saat birbirinden ayrılmaz.
  Bağlantı eskiden bir işe daha yarıyordu: aynı günün ikinci seansını başka
  kaynağın farklı saatinden ayırmaya. Bağlantıyı bırakan kaynak o izi de
  bırakmadığı için, her sayfanın o çalıştırmada yazdığı satırlar ayrıca
  tutuluyor (`wroteThisRun`). Bilinen sınır: satıcı bir seansın saatini
  değiştirir, belediyenin sayfası eski saatte kalırsa iki satır görünür;
  belediye de güncelleyince eski satır "listeden çıkan seans" olarak
  kendiliğinden silinir.
- **Biletinial'da salon etkinliğin kendi sayfasından (2026-12-30).**
  Biletinial'ın liste servisindeki mekân alanı salonu değil, satıcının
  etkinliği hangi kurumun altına koyduğunu söylüyor: turne oyunu Şehir
  Tiyatrosu adıyla, bir konser koronun adıyla geliyordu. Her seansın
  salonu artık etkinlik sayfasındaki yapısal veriden okunuyor
  (`sessionVenue`, `biletinial.ts`); liste adı yedek. Sayfadaki
  koordinatlar kullanılmıyor (0,0 ya da iki ayrı ilçedeki salon için aynı
  nokta geliyor); sitede hiçbir mekânın koordinatı ya da adresi yok. Yeni
  gelen salon adları `KNOWN_VENUES`'a eklendi: Şehir Tiyatrosu'nun sahnesi
  ile Devlet Tiyatrosu'nun Kayapınar ve Oda sahnelerinin ayrı sayfaları
  var.
- **Instagram gönderileri (2026-12).** `scripts/social/` hesabın
  (@diyarbakiretkinlik2112) gönderilerini çiziyor: 1080x1350 karusel,
  1080x1920 Reels (`reel.mp4` + kapak) ve açıklama metni. Dört tür var:
  `weekend` (hafta sonu), `free` (bugünden itibaren 7 günün ücretsiz
  etkinlikleri), `match` (Amedspor'un saati kesinleşmiş sıradaki maçı) ve
  `occasion` (özel bir dönem: yılbaşı haftası, bayram, festival). `occasion`
  ilk ve son günü (`YYYY-AA-GG`, en çok 14 gün) ve kapaktaki sorunun
  başını alır: "Yılbaşı haftasında" yazılırsa kapak "Yılbaşı haftasında
  Diyarbakır'da ne var?" olur; isteğe bağlı kendi etiketleri `#haftasonu`
  yerine geçer (`parseOccasion`, `weekend-post.ts`). Geçmiş günler
  çizilmez, tarih ya da başlık hatalıysa iş akışı ne yazılması gerektiğini
  söyleyerek durur. Kapakta sorunun son sözcükleri ("ne var?") satır
  sonunda bölünmez. İlk `occasion` gönderisi (yılbaşı haftası, 31 Aralık –
  3 Ocak) 25 Aralık'ta, ikincisi ("Yeni yılda Diyarbakır'da ne var?",
  1–10 Ocak, 9 sayfa) 30 Aralık'ta paylaşıldı. Bir satır, oyunun o günkü
  bütün saatlerini verir ("15:00 · 20:00").
  "Draw social post" iş akışı (`social-post.yml`, elle, `kind` girdisiyle;
  `occasion` için `from`, `to`, `headline`, `hashtags`)
  canlı veriden çizip sonucu artifact olarak bırakır; **hiçbir şey otomatik
  paylaşılmıyor**, paylaşım elle yapılıyor. Sayfalar HTML olarak Chromium'da
  çiziliyor, Reels kare kare ffmpeg'e veriliyor (`draw.ts`). Maçlarda afiş
  yerine kulüp arması kullanılıyor. Açıklamanın altında hesabı elle
  doğrulanmış mekânlar ve maç varsa kulüp etiketleniyor (`VENUE_ACCOUNTS`,
  `weekend-post.ts`); hesabı kesin olmayan mekân etiketlenmiyor. Bir
  tiyatronun hesabı yalnızca kendi sahnesindeki etkinlikle gelir: Cahit
  Sıtkı Tarancı Kültür Merkezi'nin öbür salonundaki turne oyunları artık
  Devlet Tiyatrosu'nu etiketlemiyor (2026-12-30).
  Afişler çizimden önce bir kez indirilip sayfalara gömülüyor
  (`posters.ts`, 2026-12-24): eskiden her sayfa afişini kendisi çekiyordu ve
  yanıt vermeyen tek bir sunucu bütün gönderiyi zaman aşımına düşürüyordu
  (`dicle.edu.tr` GitHub'ın makinelerine yanıt vermiyor; 24 Aralık'ta hafta
  sonu gönderisi bu yüzden çizilemedi). Zamanında gelmeyen afişin etkinliği
  afişsiz (baş harfli kutu) çiziliyor ve iş akışının özetinde hangi afişin
  neden gelmediği uyarı olarak yazıyor. Dicle etkinlikleri GitHub'da çizilen
  gönderide bu yüzden afişsiz; kalıcı çözüm o afişleri kendi depomuza
  kopyalamak olurdu (yapılmadı).
- **Mekân sayfalarının arama açıklaması (2026-12-22).** Her mekân için aynı
  olan genel cümle yerine sıradaki etkinlikleri adı ve tarihiyle sayıyor
  (`venueMetaDescription`, `lib/event-seo.ts`). Search Console'da en çok
  gösterilen sayfalar mekân sayfaları; sorguların çoğunda 6–11. sıradayız,
  yani az tıklanmanın asıl nedeni başlık değil sıra.
- **Arama etiketleri `<head>`'de; filtreli sayfalar birleşiyor (2026-12-22).**
  Next 15, JavaScript çalıştırdığını varsaydığı istemcilere (Googlebot
  dahil) `<title>`, açıklama, canonical ve robots etiketlerini `<body>`'nin
  içine akıtıyor; sayfanın betikleri çalıştıktan sonra da orada kalıyorlar.
  Google `<head>` dışındaki canonical'ı yok sayıyor: Search Console filtreli
  bir sayfa için "kullanıcının beyan ettiği standart URL: hiçbiri" diyordu,
  163 filtreli adres "standart sayfa olmadan kopya" sayılmıştı ve
  gösterimlerin dörtte biri Ekim–Kasım'dan kalma, artık boş olan filtreli
  sayfalara gidiyordu (asıl `/kategori/konser` 45. sıradaydı).
  `next.config.ts`'teki `htmlLimitedBots: /.*/` etiketleri herkese
  `<head>`'de veriyor — **kaldırmayın**; kontrol etmek için canlı sayfayı
  Googlebot kullanıcı aracısıyla çekip etiketlerin `</head>`'den önce
  geldiğine bakın (`next dev` bunu göstermez, üretim derlemesi gerekir).
  Filtreli liste adreslerinin kuralları (`listingIndexing`,
  `lib/event-filters.ts`): fiyat ve harita görünümü filtresiz sayfayı
  canonical gösterir; tek gün (`?gun=`) ve arama (`?q=`) `noindex`; geçmiş
  bir gün `middleware.ts`'te 308 ile günsüz listeye gider. Filtre linkleri
  `rel="nofollow"` (`components/ListingLink.tsx`). `robots.txt` artık
  yalnızca aramayı (`?q=`) kapatıyor: Kasım'da eklenen `/*?` engeli
  taramayı kesmiş ama dizindeki kopyaları dondurmuştu, çünkü engelli bir
  sayfanın yönlendirmesi de canonical'ı da görülemez. Kopyalar dizinden
  çıkana kadar (haftalar) bu engeli geri koymayın.
- **Sonuçların Google'daki görünümü (2026-12-22).** `site:` aramasında her
  sonucumuz "Vercel" site adıyla ve boş dünya simgesiyle çıkıyordu; ana
  sayfa "Konser, Tiyatro ve Etkinlik Takvimi", konser sayfası "Yaklaşan
  Konser Takvimi" başlığıyla, yani şehir adı olmadan görünüyordu. Nedenler:
  simge bağlantısı (`<link rel="icon">`) `<body>`'deydi ve adresi
  (`/icon.png?<sürüm>`) eski `/*?` robots kuralına takılıyordu; site adı
  için Google alt alan adının kendi adını seçemeyince üst alan adınınkini
  ("Vercel") kullanıyor; başlıkta tire ya da iki noktadan önceki kısa
  parçayı da site adı sayıp atabiliyor. Yapılanlar: etiketler `<head>`'de,
  robots kuralı daraltıldı, ana sayfadaki `WebSite` verisine yedek ad
  olarak alan adı eklendi (`alternateName`), ana sayfa / kategori /
  mekânlar / mekân başlıkları şehir adını içeren **tek parça** hâline
  getirildi (`lib/category-pages.ts`'teki test bunu sabitliyor). Yeni
  başlık yazarken tire, iki nokta ve dikey çizgi kullanmayın; site adını
  yalnızca düzenin eklediği son ek taşısın. Etkinlik sayfalarının
  "Ad – tarih, mekân" başlıkları Google'da olduğu gibi görünüyor, onlara
  dokunulmadı. Site adı ve simge Google ana sayfayı yeniden taradıktan
  sonra (günler–haftalar) değişir; garantisi yok.
- **Google'a yeniden taratma (2026-12-24).** Search Console'daki "Dizine
  eklenmesini iste" bu mülkte 22 ve 24 Aralık'ta günün ilk denemesinde
  "günlük kota aşıldı" verdi; topluluk raporlarına göre `vercel.app` alt
  alan adlarında sık görülen bir durum (resmî açıklaması yok). O düğmeye
  güvenmeyin. Google'a "bu sayfa değişti" demenin kalan yolu site
  haritasındaki `lastmod`; Google bu tarihlere yalnızca tutarlı ve doğru
  oldukları sürece bakıyor, her istekte "şimdi" yazan bir haritayı ise
  tümden yok sayabiliyor. `app/sitemap.ts` artık hiçbir satıra "şimdi"
  yazmıyor: etkinlik sayfası ilk görüldüğü zamanı, liste sayfaları en yeni
  etkinliklerini ya da günün başını, hepsi en az
  `MARKUP_CHANGED_AT`'i (`lib/sitemap-dates.ts`) taşıyor. Şablonda arama
  motorunun okuduğu bir şey (başlık, `<head>`, yapısal veri, bağlantılar)
  değişirse o sabiti ileri alın; her deploy'da değil. 24 Aralık itibarıyla
  Google ana sayfayı (24 Aralık) ve konser sayfasını (23 Aralık) kendiliğinden
  yeniden taramış ve ikisinde de beyan edilen canonical'ı görüyor; mekân ve
  etkinlik sayfalarının çoğu hâlâ Kasım–Aralık başındaki hâliyle dizinde.
- **Sitenin Instagram hesabı (2026-12-25).** Her sayfanın alt bilgisinde
  hesaba bağlantı var; ana sayfadaki yapısal veriye `WebSite`'ın yanına bir
  `Organization` eklendi ve hesabı `sameAs` ile sitenin kendi hesabı olarak
  gösteriyor (logo: `/icons/icon-512.png`). İkisi de
  `lib/site-identity.ts`'te; hesabın adresi değişirse tek yer orası. Google
  bu veriyi yalnızca ana sayfadan okuyor ve `Organization` adının site
  adıyla aynı olmasını istiyor (testi var).
- **Bozuk adresler (2026-12-25).** `?gun=2026-12-32` ya da `2026-13-01`
  gibi takvimde olmayan bir gün listeyi 500 hatasına düşürüyordu
  (`parseDayParam`, `lib/event-filters.ts`); artık geçersiz her değer gibi
  yok sayılıyor. Kimlik biçiminde olmayan bir etkinlik adresi
  (`/etkinlik/yarim-kalmis-link`) veritabanında hata verdiği için "Bir
  şeyler ters gitti, tekrar dene" sayfasını gösteriyordu; artık
  "bulunamadı" (`lib/event-id.ts`). Bilinmesi gereken: olmayan bir
  etkinlik, mekân ya da kategori adresi **404 değil 200** döner, çünkü
  yükleme ekranı (`loading.tsx`) yüzünden yanıt, sayfanın bulunamadığı
  anlaşılmadan başlamış olur; Next bu durumda `<head>`'e `noindex` koyar,
  yani dizine girmez. Gerçek 404 yalnızca hiçbir rotaya uymayan
  adreslerde.
- **Konser başlıkları:** konser sayfalarının `<title>`'ı "<sanatçı> Diyarbakır
  Konseri – tarih, mekân" (`concertSearchName`, `lib/event-seo.ts`); Search
  Console'daki sorguların kalıbı bu.
- **Yerel Supabase portları:** bu makinede 5432x/5532x/5632x aralıkları başka
  projelerde. Bu projeyi yerelde açmak için `supabase/config.toml`'daki
  portları geçici olarak 5732x yapıp `NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:57321`
  ile çalıştırın (config değişikliğini commit etmeyin).
- **Bilinen (yerel):** `next start` ile yerelde arama kutusu ve bazı
  client-side geçişler takılıyor (RSC yanıtı tarayıcıda bitmiyor). Canlıdaki
  kodla da aynısı oluyor, `next dev`'de ve Vercel'de sorun yok.
- **Test + CI** — `npm test` (ağ/DB gerektirmez) ve her push'ta
  typecheck + lint + test + build çalıştıran `.github/workflows/ci.yml`.

**Görsel kimlik not:** aksan rengi "Dicle" (`--color-dicle`,
`app/globals.css`). Tasarım kararlarında kural: büyük bir değişiklik
kodlanmadan önce proje sahibine görsel taslak gösterilir (bkz. "Yeni
tasarım" yukarıda).

## Mimari notlar

- İş akışlarındaki GitHub eylemleri Node 24 ile çalışan sürümlerde
  (checkout/setup-node/setup-python/upload-artifact v7, cache v6) ve
  projenin kodu iş akışlarında Node 22 ile çalışıyor (supabase-js Node 20'yi
  bırakıyor).
- Next.js **15.5.25** App Router. **Next 16'ya yükseltmeyin:** bu makinedeki
  Node 20.5.0, Next 16'nın istediği 20.9.0'ın altında.
- `lib/supabase/types.ts` tüm projenin ortak veri sözleşmesi. Elle yazıldığı
  için postgrest-js'in beklediği `Relationships`/`Views`/`Functions`
  alanlarını içermiyor; bu yüzden okumalarda `.returns<T[]>()` (tüm
  filtrelerden sonra, `.single()`'dan sonra DEĞİL), yazmalarda `as never`
  deseni kullanılıyor. Scraper tarafında aynı sorun
  `scripts/scrapers/lib/supabase-admin.ts` içinde tip seviyesinde
  adapte edilerek çözülüyor.
- Public sayfalarda `export const dynamic = "force-dynamic"` var: sayfa
  oturuma, favorilere ve URL'deki filtrelere bağlı. Herkes için aynı olan
  veri (şehir, kategoriler, yaklaşan etkinlikler, mekânlar, maçlar) ise
  `lib/public-data.ts` içinden 5 dakikalık önbellekle okunuyor
  (`unstable_cache`, etiket `public-data`). Scraper Next.js'ten geçmediği
  için yeni veri en geç 5 dakikada görünür; admin işlemleri etiketi hemen
  temizler (`revalidateTag`). Kişiye özel bir okumayı bu dosyaya koymayın.
  **Yaş sınırı (2026-12-30):** Next'in veri önbelleği elindeki kopyayı ne
  kadar eski olursa olsun verip arkada yeniler; günlerdir açılmamış bir
  sayfa ilk ziyaretçiye (çoğu zaman bir arama motoruna) günler önceki
  veriyi gösteriyordu (dört gün önce silinmiş etkinlikler ilk istekte tam
  sayfa olarak açıldı). Taramanın değiştirdiği okumalar (etkinlikler,
  maçlar, mekânlar) artık en çok bir saatlik kopyadan verilir
  (`PUBLIC_DATA_MAX_AGE_SECONDS`, `lib/bounded-read.ts`); kopya daha
  eskiyse veritabanı doğrudan okunur, o da yanıt vermezse eski kopya
  verilir. Bunu yerelde değil canlıda doğrulayın: `.env.local` yerel
  veritabanını gösteriyor.

## Tekrar tekrar ısıran iki konu

### 1. Saat dilimi

Her etkinlik saati UTC olarak saklanır, Türkiye saatiyle (UTC+3, 2016'dan
beri DST yok) gösterilir. İki tuzak var ve ikisi de canlıda 3 saatlik yanlış
saat olarak patladı:

- `new Date("2026-09-18T20:00:00")` — offset'siz string **runtime'ın** saat
  dilimine göre okunur (Vercel ve GitHub Actions = UTC). Bunun yerine
  `parseIstanbulLocalTime` (scraper) veya `lib/istanbul-time.ts` (uygulama).
- `Intl.DateTimeFormat`'a `timeZone` vermemek — aynı hata, gösterim
  tarafında.
- Ek olarak: `hour12: false` ile `hourCycle: "h23"` aynı şey DEĞİL. Bazı
  locale'lerde ilki gece yarısını "24:15" diye yazar ve
  `<input type="datetime-local">` bunu geçersiz sayıp alanı boş gösterir.
  Her zaman `hourCycle` kullanın.

Bunların hepsi testlerle sabitlendi ve testler bilerek **Türkiye olmayan,
DST uygulayan** bir saat diliminde (`America/New_York`) koşuyor — böylece
bir regresyon production'da değil, test çıktısında görünüyor.

Aynı tuzak "bugün mü" karşılaştırmalarında da geçerli: kartlardaki
"Bugün/Yarın" rozetini üreten `formatEventBadge` (`lib/format-event.ts`)
hem etkinliğin hem de `now`'un **İstanbul takvim gününü** hesaplayıp
karşılaştırır. UTC tarihlerini karşılaştırmak, İstanbul'da 00:00–03:00
arasındaki etkinlikleri bir gün yanlış etiketler.

### 2. Kaynaklar tarih formatı konusunda tutarsız

biletinial'in `SeanceDate` alanı aynı Türkiye saatini bazen "Z" ekiyle,
bazen eksiz döndürüyor. Bu iki ayrı buga yol açtı: biri saati hesaplarken
(`parseIstanbulLocalTime`), diğeri JSON-LD kaydını eşleştirirken
(`stripDateTimeOffset` uygulanmadığı için etkinliklerin ~%80'i fiyatsız
kaldı). **Bir kaynaktan gelen iki zaman damgasını karşılaştırırken önce
`stripDateTimeOffset`'ten geçirin.**

## Dedup ve moderasyon

- Dedup anahtarı **`(title, start_at)` tam eşleşme + normalize edilmiş
  başlık fallback'i**. `venue_id` bilerek dışarıda (iki kaynak aynı mekânı
  farklı yazıyor — "... Kültür ve Kongre Merkezi" vs "... KKM"). Tam
  eşleşme bulunamazsa `upsertScrapedEvent` aynı `start_at`'teki satırları
  çekip `normalizeTitleForDedup`/`titlesMatchForDedup`'la ("Konseri",
  "Oyunu" gibi tür sözcüklerini ve noktalama işaretlerini atan, eşitlik VEYA
  içerme kontrolü yapan) karşılaştırıyor. 2026-09-16'da bubilet eklenince
  bu gerçek bir prod bug'ıydı: "Büyük Afrika Sirki" (biletix) vs "Büyük
  Afrika Sirki Oyunu" (bubilet) canlıda iki ayrı kart olarak görünüyordu.
  Detay ve gerekçe: `scripts/scrapers/lib/upsert-event.ts`'nin başlığı.
  **2026-09-16'da ikinci bir fallback daha eklendi:** aynı `start_at`
  bazlı karşılaştırma bile bazı gerçek çiftleri kaçırıyordu, çünkü
  kaynaklar aynı etkinliği FARKLI saatlerle bildiriyor (biletix'in
  "Dedublüman"ı 20:00, bubilet'in "Dedublüman Konseri"si 21:00 — kapı
  açılışı/gösteri başlangıcı farkı ya da vendor'ların kendi yuvarlaması).
  Şimdi tam eşleşme + aynı `start_at` fallback'i de bulamazsa, üçüncü bir
  sorgu aynı İstanbul takvim gününe düşen ve FARKLI bir kaynaktan gelen
  satırları çekip `sameDayCrossSourceMatch`'le karşılaştırıyor. "Farklı
  kaynak" şartı kritik: tek bir kaynağın kendi sayfası aynı gün gerçekten
  iki ayrı seans listeleyebiliyor (matine + akşam, örn. "Alice Harikalar
  Diyarında") — bunlar birleştirilmemeli. Detay: `lib/normalize.ts`'teki
  `sameDayCrossSourceMatch`/`istanbulCalendarDate` ve
  `upsert-event.ts`'nin başlığı.
  **2026-12-30'da aynı gün sorgusuna bir kural daha eklendi ("tek sanatçı,
  iki ad"):** iki satıcı bir gösteriyi tireden sonra bambaşka adlarla
  yazabiliyor (Biletix "Baturay Özdemir - Sevgililer Günü Özel", Bubilet
  "Baturay Özdemir - Maskara": aynı akşam, saat, salon ve fiyat, sitede iki
  kart). Başlık karşılaştırması bunları birleştiremez.
  `sameDayCrossSourceMatch` başlıklar tutmadığında artık şuna da bakıyor
  (`sameActUnderTwoNames`, `lib/normalize.ts`): tireden önceki ad aynı (en
  az altı harf), başlangıç anı aynı, mekân aynı ve sayfalar iki ayrı
  satıcının sitesinde. Dördü birden tutmazsa kayıtlar ayrı kalır. Mekân
  şartı gerekli, çünkü tireden önceki her zaman sanatçı değil ("Yılbaşı
  Özel - …" aynı gece iki ayrı mekânda iki ayrı etkinlik olabilir). "Aynı
  mekân" `venue_id` eşitliği değil, sitenin iki yazımı aynı mekân sayfasına
  koyması (`venueSlug`): bu çiftin iki kaydı iki ayrı mekân satırına
  bağlıydı. Bunun için aynı gün sorgusu satırların mekân adını, ayrıca
  gelen etkinliğin mekân adını okuyor; sorgular hâlâ mekâna göre süzmüyor.
  Var olan çift, tam eşleşme her kaynağı kendi kaydına götürdüğü için
  kendiliğinden birleşmez: o akşam birleştirme iş akışıyla silindi.
  Bu fallback'ler **yeni** satırları korur — o tarihten önce oluşmuş çift
  kayıtlar için `scripts/scrapers/merge-duplicate-events.ts` var (tek
  seferlik, dry-run varsayılan, `--apply` ile siler, artık aynı
  `sameDayCrossSourceMatch`'i kullanıyor ki ikisi birbirinden sapmasın;
  hangi DB'ye bağlıysa `.env.local`/ortam değişkenleri onu temizler —
  **production'ı temizlemek için o değişkenleri bilerek production'a
  yönlendirmek gerekiyor**, ayrı bir "prod modu" yok). 2026-09-16'da
  production'da 5 gerçek çift bulundu ve `--apply` ile silindi
  (134 → 129 etkinlik). Betik 2026-12-30'dan beri yalnızca henüz
  başlamamış etkinliklere bakıyor (`stillAhead`): geçmiş bir etkinliği
  birleştirmek sitede bir şey değiştirmez, yanlış bir birleştirmeyi de
  sonraki tarama düzeltemez (o günkü listede üç gün önceki bir gösterinin
  kümesi çıkmıştı).
- Scraped etkinlikler **doğrudan `approved`** olarak giriyor; onay kuyruğu
  kaldırıldı (kaynakların hepsi resmi bilet satıcısı ya da belediyenin
  kendisi). Ama bir admin elle "reddet" derse, sonraki scrape içeriği
  tazeler ve `status`'a **dokunmaz** — reddi geri almaz.
- İleride düşük güvenli bir kaynak eklenirse (ör. plan.md'deki Instagram
  fikri) o kaynak `status: "pending"` yazmalı; bu varsayılanı miras almamalı.

## Bilinen durumlar

- **Belediye scraper'ı dönem dönem 0 etkinlik getirir — bu normal**
  (30 Aralık'ta 8 seans vardı). 2026-09-15'te doğrulandı: sayfada 20
  etkinlik vardı ama hepsi Mart–Haziran tarihli, yani geçmişti. Log bunu
  açıkça yazıyor ("the municipality has nothing upcoming published right
  now"). Sıfır ham etkinlik görülürse log farklı bir mesaj verir — o zaman
  sayfa yapısı değişmiş demektir.
- **biletinial'de ~14/85 etkinlikte fiyat ve bitiş saati yok.** Kaynak
  kaynaklı: biletinial'in JSON-LD'si sadece en yakın ~10 seansı listeliyor,
  uzak tarihli bir etkinlik henüz orada değil. Tarih yaklaştıkça kendiliğinden
  düzeliyor. Açıklama metni bundan etkilenmiyor (sayfa gövdesinden alınıyor).
- **bubilet.com.tr artık scrape ediliyor — bilinçli bir istisna.** Tüm
  siteyi kapsayan bir Cloudflare bot koruması var; başta bunu
  aşmanın "otomatik erişim istemediğini açıkça belirtmiş bir siteye karşı
  tespit-atlatma aracı yazmak" olacağı gerekçesiyle bilerek yapılmamıştı
  (parse.bot gibi üçüncü parti servisler de aynı sebeple reddedilmişti).
  2026-09-16'da proje sahibi bu riski bilerek kabul edip devam etmeyi
  istedi. Uygulama: `scripts/scrapers/bubilet_fetch.py` (Python;
  2026-12-30'a kadar `cloudscraper`, o günden beri `curl_cffi` ile)
  Cloudflare'i aşıp ham JSON'u çekiyor,
  `scripts/scrapers/bubilet.ts` bunu alt süreç olarak çalıştırıp sonucu
  normal normalize/resolve/upsert boru hattına sokuyor — depodaki **tek**
  Python bağımlılığı bu. Detaylar ve gerekçe: `bubilet_fetch.py`'nin
  başlığı ve `scripts/scrapers/README.md`. Bu, bir sonraki engellenmiş
  kaynak için otomatik bir emsal değil — her seferinde ayrı bir karar.
  **Ayrıca:** bubilet'in `city/{id}/tag/{id}` filtresi güvenilir değil —
  ulusal turneye çıkan bir etkinlik (örn. "Bosphorus Open Air Metal Fest",
  gerçek mekânı İstanbul) `city/21` (Diyarbakır) altında da döndü.
  `bubilet_fetch.py` artık her mekânın kendi `cityId`'sini kontrol edip
  gerçekten Diyarbakır olmayanları atıyor (`is_actually_diyarbakir`).
- **Instagram'dan yarı-otomatik etkinlik ekleme eklendi (2026-09-16).**
  `/admin/etkinlik/instagramdan-ekle` — admin caption metnini yapıştırır,
  poster görselini yükler; sunucu Instagram'a HİÇBİR istek atmaz. Görsel
  Supabase Storage'a (`event-images` bucket) yüklenir, Claude Haiku
  (vision) ile alan çıkarımı yapılır, sonuç mevcut event formuyla
  önizlenir/düzeltilir, kaydedilince `status: "pending"` olarak eklenir —
  yayına girmeden önce mevcut `/admin` onay kuyruğundan geçer. Yeni env
  değişkeni: `ANTHROPIC_API_KEY` (`.env.local` + Vercel; scrape cron'una
  eklenmedi, bu akış sadece admin panelinde çalışıyor). Afişte çoğu zaman
  yıl yazmaz ve modelin saati yoktur: istek 30 Aralık 2026'dan beri
  İstanbul'daki günü ve yılsız bir tarihin hangi yıla düştüğünü de söyler
  (önceden yıl modele bırakılıyordu, örnekteki tek yıl da 2026'ydı).
  **Prod'a almadan önce**
  `supabase/migrations/0004_event_images_bucket.sql` (`event-images`
  Storage bucket'ı + iki RLS politikası) production Supabase projesine de
  uygulanmalı (`npx supabase db push` veya Supabase dashboard'ının SQL
  editörü ile, diğer migration'larda olduğu gibi) — yoksa görsel yükleme
  adımı başarısız olur. Detay:
  `docs/design/instagram-assisted-entry.md`.
- **Web push bildirimleri yok** (plan.md Faz 1'de var, ertelendi).
- `.env.local` yerel Supabase'i (`127.0.0.1:54321`) gösteriyor. Scraper'ları
  elle çalıştırırsanız **yerel** DB'ye yazarlar. Dikkat: env değişkenlerini
  temizlemek bunu engellemez, çünkü `supabase-admin.ts` `.env.local`'i
  dotenv ile kendisi yüklüyor.
- **`vector` (analytics) konteyneri Windows'ta çöküyor** — `supabase/config.toml`'da
  `[analytics] enabled = false` ile kalıcı çözüldü, geri açmayın.

## Geliştirme

```bash
npx supabase start   # yerel Supabase (Docker Desktop açık olmalı)
npm run dev          # http://localhost:3000

npm test             # 600 test, ağ ve DB gerektirmez, ~2 sn
npm run typecheck
npm run lint
npm run scrape       # bütün scraper'ları çalıştırır (.env.local'deki DB'ye yazar)
```

> **Not:** `npm run build` çalışırken `npm run dev` açıksa `.next` kilidi
> yüzünden takılabilir. Ya dev server'ı kapatın ya da build'i Vercel'e
> bırakın.

> **Not:** `npm run scrape` bubilet için Python 3 + `pip install -r
> scripts/scrapers/requirements.txt` ister (bkz. `scripts/scrapers/README.md`).
> Kurulu değilse sadece bubilet parser'ı hata verir, diğer kaynaklar
> etkilenmez.

Yeni test dosyası eklerseniz `package.json`'daki `scripts.test` listesine de
ekleyin — Node 20'nin test runner'ı `.ts` dosyalarını glob'layamıyor.
`scripts/test-registry.test.ts` bunu unutursanız sizi uyarır.

**Yerel test admin kullanıcısı** (iki adım da gerekli — sadece auth
kullanıcısı oluşturmak `/admin`'e girmeye yetmez):

```bash
# 1) Auth kullanıcısı oluştur, dönen "id"yi not al
curl -s -X POST "http://127.0.0.1:54321/auth/v1/admin/users" \
  -H "apikey: <SERVICE_ROLE_KEY>" \
  -H "Authorization: Bearer <SERVICE_ROLE_KEY>" \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"test1234","email_confirm":true}'

# 2) O id'yi admin_users tablosuna ekle
curl -s -X POST "http://127.0.0.1:54321/rest/v1/admin_users" \
  -H "apikey: <SERVICE_ROLE_KEY>" \
  -H "Authorization: Bearer <SERVICE_ROLE_KEY>" \
  -H "Content-Type: application/json" \
  -d '{"id":"<yukarıdaki id>"}'
```

Normal kullanıcılar için `/kayit` yeterli — `admin_users`'a eklenmedikleri
sürece admin olmazlar.

## Sırada ne var (öneri)

1. **Daha fazla kaynak.** Asıl hedef bu — bubilet eklendi (bkz. yukarısı),
   sırada belediye/bubilet dışındaki kurumlar (üniversiteler, kültür
   merkezleri, mekânların kendi siteleri) ve plan.md'deki Instagram fikri.
2. **Dedup'ın kalan sınırı** — 2026-09-16'da eklenen normalize edilmiş
   başlık fallback'i ("Konseri"/"Oyunu" gibi ekleri ve noktalamayı atan
   eşitlik/içerme kontrolü) ve aynı gün + farklı kaynak fallback'i
   (`sameDayCrossSourceMatch`) bilinen vakaların hepsini çözdü, ama gerçek
   fuzzy matching (yazım hatası, kelime sırası, çeviri farkı) değil ve
   sadece TEK gün içindeki saat farklarını kapsıyor — canlıda yeni bir
   çift kayıt türü görülürse ilk şüphelenilecek yer `lib/normalize.ts`'teki
   `titlesMatchForDedup`/`sameDayCrossSourceMatch`.
3. **Web push bildirimleri.**
4. Search Console'da "Sayfa sayısı" raporunu izlemek: "standart sayfa
   olmadan kopya" (22 Aralık'ta 163) azalmalı, "uygun standart etikete sahip
   alternatif sayfa" ve "yönlendirmeli sayfa" artmalı; performans raporunda
   `?gun=`/`?fiyat=` adreslerinin gösterimi `/kategori/...` ve `/`'ye
   geçmeli. Google'da `site:diyarbakiretkinlik.vercel.app` aramasıyla site
   adının ("Vercel" yerine "Diyarbakır Etkinlik" ya da alan adı), simgenin
   ve başlıkların değişip değişmediğine de bakın.
5. Sıra yükseltmek için siteye dışarıdan bağlantı (mekânlar, yerel haber
   siteleri). Kod tarafında başlık/açıklama işi büyük ölçüde bitti.
6. Instagram'da otomatik paylaşım (Business hesap + Facebook sayfası + API
   anahtarı gerekir); şimdilik gönderiler elle paylaşılıyor.
7. Bubilet'in listesinden tamamen çıkan etkinlikleri de yakalamak: betik
   reddedilen kategorileri artık bildiriyor; bir kategorisi reddedilen
   çalıştırmada kaynak değerlendirme dışı bırakılırsa `run-all.ts`'te
   `wholeListing: true` yapılabilir (yukarıda "Bubilet'te eksik kalan").
   Başka güne alınan seanslar 25 Aralık'tan beri yakalanıyor.
8. Bubilet 30 Aralık akşamından beri yine okunuyor (yukarıda "Bubilet'in
   reddi"). Sıradaki taramalarda bakılacak iki şey: GitHub'ın sunucularından
   yanıt gelmeye devam ediyor mu (kayıtta kategori başına etkinlik sayısı
   ya da `refusal:` satırı), ve yeni çift kart çıkıyor mu (iki satıcının
   bir gösteriyi farklı adla yazması; "Dedup ve moderasyon"). Holly
   Stone'un iki etkinliğinde hangi satıcının saatinin doğru olduğu hâlâ
   bilinmiyor.
9. Taramanın saati önemliyse iş akışını dışarıdan tetiklemek: saat başından
   kaydırmak (06:23 ve 18:23 UTC) gecikmeyi azaltmadı.
