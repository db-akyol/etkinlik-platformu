# Oturum Özeti — Diyarbakır Etkinlik Platformu

Bu dosya, projenin **şu anki durumunu** anlatır: projeye yeni katılan ya
da aradan zaman geçtikten sonra dönen biri işi kaldığı yerden devam
ettirebilsin diye. Projenin orijinal planı için
[`docs/plan.md`](./plan.md); scraper'ların ayrıntısı için
[`scripts/scrapers/README.md`](../scripts/scrapers/README.md).

**Son güncelleme:** 2026-12-25 — Aralık ayında eklenenler "Şu an ne
çalışıyor" altında: Instagram gönderi üreticisi (karusel + Reels; hafta
sonu, ücretsiz etkinlikler, maç günü, özel günler), Dicle Üniversitesi'nin
yerel bilgisayardan çekilmesi, ulaşılamayan kaynak bildirimi, mekân
sayfalarının arama açıklamaları, arama etiketlerinin `<head>`'e alınması
(Google canonical'ı hiç görmüyordu, aşağıya bakın), sitenin Instagram
hesabına bağlanması, tarama saatinin saat başından kaydırılması ve
kaynağın listeden çıkardığı seansların bulunup silinmesi.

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
  2026-12-21 çalıştırmasından):
  - `biletinial.com` — 67 etkinlik
  - `biletix.com` — 17 etkinlik
  - `diyarbakir.bel.tr` (Büyükşehir Belediyesi) — 2 etkinlik
  - `bubilet.com.tr` — 41 etkinlik (Konser/Tiyatro/Atölye/Spor
    kategorilerinden; Cloudflare bypass gerektiren tek kaynak, aşağıya bakın)
  - `tff.org` — Amedspor'un sıradaki maçları (aşağıya bakın)
  - Dicle Üniversitesi — GitHub'dan ulaşılamıyor, yerelden çekiliyor
    (aşağıya bakın)
- **Tarama saatleri (2026-12-25).** `scrape.yml` artık `23 6,18 * * *`
  (Türkiye saatiyle 09:23 ve 21:23). Eski `0 6,18` zamanlamasında 17–23
  Aralık çalıştırmaları 3–8 saat geç başladı, 10–15 Aralık'ta günde iki
  yerine tek çalıştırma oldu. GitHub'ın kendi belgesi zamanlanmış işlerin
  yoğunlukta geciktiğini, en çok saat başlarında yığıldığını ve bazılarının
  hiç çalıştırılmadığını söylüyor; saat başından uzak bir dakika bu
  olasılığı azaltır, saati garanti etmez. Gerçek başlama saatlerine
  `gh run list --workflow scrape.yml --event schedule` ile bakılır. Depoda
  60 gün hiç hareket olmazsa GitHub zamanlanmış işleri kendiliğinden
  kapatır.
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
  geliyordu). Yaklaşan etkinliği olmayan mekân `noindex` ve sitemap dışı.
  Sayfa altına site bağlantıları (footer) eklendi. Konser/tiyatro başlıkları
  içinde bulunulan ayı taşıyor (`{ay}`, `lib/category-pages.ts`).
- **Dicle Üniversitesi (2026-12-08)** — `scripts/scrapers/dicle-universitesi.ts`,
  üniversite sitesinin kendi JSON servisinden. Tarih gün olarak geliyor; saat
  ve salon elle yazılmış metinden okunuyor ("Saat: 13.00 / Yer: …"). Saati
  yazmayan etkinlikler (çok günlü sempozyumlar) alınmıyor. Fiyat bilinmiyor
  olarak kalıyor. Konuşmalar yeni "Seminer" kategorisine giriyor; tüm salonlar
  tek mekân sayfasında (`/mekan/dicle-universitesi`).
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
  `remove` girdisiyle silindi. Beklemeli (kendiliğinden) silme henüz bir
  zamanlanmış çalıştırmada görülmedi; ilk görüldüğünde çalıştırmanın
  sayfasından kontrol edilmeli. İlk adaylar 25 Aralık gecesi (21:03 UTC)
  işaretlenen üç Bubilet kaydı: "Jurnal" 19 Şubat, "Karlar Ülkesi Gizemli
  Orman" ve "Fehim Paşa Konağı" 21 Şubat. En az 6 saat sonraki ilk
  çalıştırmada silinmeleri beklenir.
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
  - **Bubilet'te eksik kalan:** `bubilet_fetch.py` çekemediği kategoriyi
    hata vermeden atlıyor, yani eksiksiz görünen bir çalıştırma listenin
    bir kısmını kaçırmış olabilir. Bu yüzden Bubilet'in listesinden
    tamamen çıkan (iptal edilen) etkinlik yakalanmıyor; yakalanması için
    betiğin atladığı kategoriyi bildirmesi gerekir. Önceden her etkinliğin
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
  sayılıyor ve kalıcı bir kesinti bir kez, sonra haftada bir bildiriliyor
  (`scrape.yml`'deki sayaç adımı). Sayfa yapısı değişip sıfır etkinlik
  dönmesi ise hâlâ hata.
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
  3 Ocak) 25 Aralık'ta paylaşıldı.
  "Draw social post" iş akışı (`social-post.yml`, elle, `kind` girdisiyle;
  `occasion` için `from`, `to`, `headline`, `hashtags`)
  canlı veriden çizip sonucu artifact olarak bırakır; **hiçbir şey otomatik
  paylaşılmıyor**, paylaşım elle yapılıyor. Sayfalar HTML olarak Chromium'da
  çiziliyor, Reels kare kare ffmpeg'e veriliyor (`draw.ts`). Maçlarda afiş
  yerine kulüp arması kullanılıyor. Açıklamanın altında hesabı elle
  doğrulanmış mekânlar ve maç varsa kulüp etiketleniyor (`VENUE_ACCOUNTS`,
  `weekend-post.ts`); hesabı kesin olmayan mekân etiketlenmiyor.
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
  Bu fallback'ler **yeni** satırları korur — o tarihten önce oluşmuş çift
  kayıtlar için `scripts/scrapers/merge-duplicate-events.ts` var (tek
  seferlik, dry-run varsayılan, `--apply` ile siler, artık aynı
  `sameDayCrossSourceMatch`'i kullanıyor ki ikisi birbirinden sapmasın;
  hangi DB'ye bağlıysa `.env.local`/ortam değişkenleri onu temizler —
  **production'ı temizlemek için o değişkenleri bilerek production'a
  yönlendirmek gerekiyor**, ayrı bir "prod modu" yok). 2026-09-16'da
  production'da 5 gerçek çift bulundu ve `--apply` ile silindi
  (134 → 129 etkinlik).
- Scraped etkinlikler **doğrudan `approved`** olarak giriyor; onay kuyruğu
  kaldırıldı (kaynakların hepsi resmi bilet satıcısı ya da belediyenin
  kendisi). Ama bir admin elle "reddet" derse, sonraki scrape içeriği
  tazeler ve `status`'a **dokunmaz** — reddi geri almaz.
- İleride düşük güvenli bir kaynak eklenirse (ör. plan.md'deki Instagram
  fikri) o kaynak `status: "pending"` yazmalı; bu varsayılanı miras almamalı.

## Bilinen durumlar

- **Belediye scraper'ı şu an 0 etkinlik getiriyor — bu normal.** 2026-09-15'te
  doğrulandı: sayfada 20 etkinlik var ama hepsi Mart–Haziran tarihli, yani
  geçmiş. Log artık bunu açıkça yazıyor ("the municipality has nothing
  upcoming published right now"). Sıfır ham etkinlik görülürse log farklı bir
  mesaj verir — o zaman sayfa yapısı değişmiş demektir.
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
  istedi. Uygulama: `scripts/scrapers/bubilet_fetch.py` (Python,
  `cloudscraper` ile) Cloudflare'i aşıp ham JSON'u çekiyor,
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
  eklenmedi, bu akış sadece admin panelinde çalışıyor). **Prod'a almadan
  önce** `supabase/migrations/0004_event_images_bucket.sql` (`event-images`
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

npm test             # 463 test, ağ ve DB gerektirmez, ~2 sn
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
7. Bubilet'in listesinden tamamen çıkan etkinlikleri de yakalamak:
   `bubilet_fetch.py` atladığı kategoriyi bildirmeli (ya da çalıştırmayı
   durdurmalı); o zaman `run-all.ts`'te `wholeListing: true` yapılabilir
   (yukarıda "Bubilet'te eksik kalan"). Başka güne alınan seanslar
   25 Aralık'tan beri yakalanıyor.
8. Yeni tarama saatinin (06:23 ve 18:23 UTC, 25 Aralık akşamı devreye
   girdi) gecikmeyi azaltıp azaltmadığına bakmak; gecikme sürerse iş akışını
   dışarıdan tetiklemek gerekir.
