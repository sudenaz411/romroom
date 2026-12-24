# proje22: neon odada robotun içi

ROM-game gibi tarayıcıda çalışan bir 3B sahne. Mekan: kullanıcının verdiği iki referans fotoğraftaki neon ışıklı oda.
Odada arka duvarın önünde, panonun iki yanında yan yana iki kaide var, ikisi de odaya bakar: solda Stäubli TX2-60 endüstriyel robot (yanında CS9 kabini), sağda UR5e + Robotiq 2F-85 cobot
(yanında kontrol kutusu). Kullanıcı robotu seçer, döndürür, parçaya dokunup ayırır, eklemin içini görür, ekleme hareket
komutu verip sürücü, motor, redüktör, enkoder ve kontrol yazılımının birlikte çalışmasını izler. Odada birinci şahıs
yürünür. "Çalıştır" ile güç gelir, frenler açılır; cobot bir parçayı alıp bırakır, Stäubli üç kaba dozlama yapar, sonra
ikisi de hazır konuma dönüp frenleri kapatır. Çalışırken kolun içi röntgenle, eklem açıları etiketle, sinyaller noktalarla görünür.
Sayfa **ana menüyle** açılır (arkada oda yavaşça döner): "Serbest dolaş" (birinci şahıs gezme) ve "Hızlı tur". `P` her şeyi dondurur, "Devam et" / "Ana menüye dön" çıkar.
Hızlı tur: cobot (ayır, birleştir, çalıştır) → Stäubli (aynısı) → uyum sağlayan robot (2 parça) → ekran: saha ekipmanları → kütüphanedeki altı proses (birer döngü) → "Tur bitti".
Sol duvarın önünde **fiziksel yapay zekâ istasyonu** var: masa, küçük kol (UR5e %75), tepe kamerası. Önüne gelince E çıkar; E kamerayı
makineye yaklaştırır ve 4 tur başlar: her turda masada rastgele yerde, rastgele biçim (küp, silindir, çubuk, altıgen) ve boyutta bir parça belirir,
robot onu kamera görüntüsünden bulur, biçimini tanır, kavramayı seçer, tutucuyu ayarlayıp alır ve kenardaki kutuya koyar. Panelde canlı kamera
görüntüsü, her adımın algoritması ve modül türü (ortak / sahaya özel / müşteri verisi) görünür.
Sağ duvarın önünde **otomasyon hücresi** (içinde saha ekipmanları masasının hareketsiz, tıklanmayan görüntüsü), onun önünde ayaklı ekran var. Önüne gelince E ekranı açar (Q/Esc kapatır); ilk sayfada iki büyük
seçenek çıkar: **Basic Field Equipment** ve **Robot Yazılımı Kütüphanesi**. Seçilen sayfada "← Geri" ilk sayfaya döndürür. Kütüphane sayfasında solda ayrı çizilen
gerçekçi bir robot hücresi (profil çerçeve, delikli masa, UR5e, tepe kamerası), sağda ortak beceriler (Recognize, Locate, Pick, Align, Insert,
Place, Test, Sort), üç müşteri prosesi (Intelligent Sorting, Adaptive Assembly, Intelligent Testing), müşteri iş akışı (sırala, çıkar, ekle,
doğrulama), müşteriye özel veri / eğitim / entegrasyon. Seçilen akış hücrede gerçekten çalışır; "Ortamı değiştir"
düğmeleri (karıştır, gövdeyi taşı, gövdeyi 2.5 mm it, sonraki test kalsın) robotun yeniden algılayıp uyduğunu gösterir.
Kütüphanede üç yazılım kütüphanesi daha var (aynı ekran, aynı hücre): **Quality Inspection** (flanş ölçümü, kusur, OCR, PASS/FAIL), **Skill Learning**
(gösterimle öğrenilen konnektör takma, kaydedilip yeniden kullanılır), **Machine Tending** (CNC yükleme/boşaltma, PLC sinyalleri, hata durumları).
**Basic Field Equipment** sayfası (kodda `field` prosesi): sensör, I/O kutusu, switch, seri–Ethernet dönüştürücü, PLC, kamera, tutucu, HMI hücrede tıklanır;
"Çalıştır" sensörden PLC'ye, robota ve kavrama geri bildirimine giden sinyali 10 adımda gösterir (elektrikli / pnömatik tutucu, kablo ve kavrama arızası).
Kullanıcıyla Türkçe konuş. Kullanıcı sonucu ekran görüntüsünden değerlendirir.

## Teknoloji

ROM-game ile aynı: Vite + TypeScript + three.js 0.187 (npm). `npm run dev` ile açılır.
ROM-game 5173 portunu kullandığı için bu proje genelde **5174**'te açılır.

## Dosyalar

| Dosya | İş |
|---|---|
| `src/config.ts` | Oda ölçüleri, renkler, lamba ve pano yerleşimi. Ölçüyü burada değiştir. |
| `src/main.ts` | Çizici, bloom, ortam haritası, kamera, oyun döngüsü (`tickers`), sergilerin yeri; test kancası (`window.scene/camera/controls/exhibits`) |
| `src/room.ts`, `src/panels.ts`, `src/textures.ts` | Oda: zemin, duvarlar, neon şeritler, kafes tavan, lambalar, panolar, prosedürel dokular |
| `src/exhibits/fanus.ts` | Robotun dikdörtgen kaidesi (altta neon şerit, çalışma yönüne dönük) ve seçim kutusu; cam fanus kaldırıldı |
| `src/exhibits/staubli.ts` | TX2-60: STL'ler, URDF eklemleri, eklem modüllerinin yeri, takım değiştirici + pnömatik tutucu |
| `src/exhibits/cobot.ts` | UR5e GLB (ROM-game'den), eklem modüllerinin yeri |
| `src/exhibits/joint-module.ts` | Eklem modülü: enkoder, sürücü kartı (yalnız cobot), fren, motor, redüktör (harmonik ya da sikloidal), rulman, çıkış flanşı |
| `src/exhibits/cabinet.ts` | Kontrol kabini: CS9 (6 sürücü içinde) ya da UR kutusu (sürücü yok), öğretme paneli |
| `src/exhibits/exhibit.ts` | Bir sergi: kaide + robot + kabin + kablo; ayrılma, röntgen, kenar parıltısı, sinyal noktaları; iş programı (`run`, adımlar `Step`), kaplar, parça, damlalar, canlı eklem etiketleri |
| `src/sim/drive.ts` | Servo döngüsü: trapez yörünge, PID, akım sınırı, yerçekimi yükü, fren durumları |
| `src/inspect.ts` | Arayüz ve etkileşim: yürüme (WASD, sürükle-bak, engeller), tıklama, kamera uçuşu, orbit, parça listesi, hareket paneli, çalışma paneli, döngü şeması, grafik; test kancası `window.inspect` |
| `src/exhibits/robot.ts` | Ortak robot biçimi, `setJoint`, sayısal ters kinematik `solveIK` (iş noktası hedefe, takım aşağı) |
| `src/content.ts` | Ekrandaki bütün Türkçe metinler (istasyon adımları `AI_STEPS`, kütüphane becerileri ve prosesleri `LIB_*` dahil) |
| `src/ai/station.ts` | Fiziksel yapay zekâ istasyonu: masa, kamera, kol; tur programı (async adımlar), parça üretimi, biçim yorumu, aday kavramalar, bilek hizalama, yol çizimi, tutucu kalibrasyonu |
| `src/ai/vision.ts` | Makine görüşü: kameradan gerçek çizim + piksel okuma, HSV bölütleme, bağlı bileşen, momentler, üst yüz kontur analizi (radyal profil, 4./6. Fourier), piksel → masa |
| `src/ai/ui.ts` | İstasyon paneli (kamera görüntüsü ve üstüne çizimler, adımlar), E/Esc, yakınlaşma; test kancası `window.ai` |
| `src/ai/arm.ts` | Ortak robot kontrol katmanı (istasyon ve kütüphane hücresi kullanır): eşzamanlı eklem hareketi, tutucu kalibrasyonu, IK, bilek hizalama, yol önizleme |
| `src/lib/kiosk.ts` | Odadaki ayaklı kütüphane ekranı (tuval dokusu), önündeki nokta ve engel |
| `src/lib/props.ts` | Hücre donanımı: 40×40 profil, masa, koruma çerçevesi, kamera köprüsü, ışık kulesi; üç prosesin düzeneği ve parçaları (ölçüler burada) |
| `src/lib/cell.ts` | Hücre: ayrı WebGLRenderer + bloom + OrbitControls; sekiz becerinin uygulaması, döngü, müdahaleler, akış doğrulaması `validate` |
| `src/lib/ui.ts` | Tam ekran kütüphane arayüzü, kamera görüntüsü ve kuvvet grafiği; test kancası `window.lib` |
| `src/content-lib.ts` | Üç yeni kütüphanenin metinleri: beceriler `EXT_SKILLS`, algoritmalar `ALGOS` ve gerçek/basit/temsili ayrımı `ALGO_RUN`, müşteri akışları (`presets`), modül tablosu, ticari bilgi, akış kuralları `RULES` |
| `src/lib/demo.ts` | Yeni kütüphanelerin ortak temeli `Demo` (çizim yardımcıları, kavra/bırak, kayıtlı beceri `LIB_STATE.saved`), akış doğrulaması `validateExt` |
| `src/lib/metrology.ts` | Görüntü ölçümü: çember uydurma, Hough, plaka açısı, OCR, yama belleği |
| `src/lib/quality.ts`, `src/lib/learning.ts`, `src/lib/tending.ts` | Üç kütüphanenin düzeneği, becerileri, müdahaleleri |
| `src/lib/emptycell.ts` | Odadaki otomasyon hücresi (zemin plakası, kamera askısı, engel; cam ve iskelet yok); içindeki görüntüyü `LibCell.fieldStill` verir |
| `src/lib/still.ts` | Sahnenin o anki hâlini malzemeye göre birleştirilmiş hareketsiz modele çevirir |
| `src/lib/field.ts`, `src/content-field.ts` | Saha ekipmanları sekmesi (`FieldDemo`: kablolar, `send()` sinyal noktaları, tıklama kutuları, HMI, pnömatik tutucu, `run()` çevrimi) ve metinleri |
| `src/tour.ts` | `Game`: ana menü, durdurma, hızlı turun durakları (`stops`), atlama; test kancası `window.game` |
| `src/bake.ts` | Oda ışık haritası: canlı olmayan lambalar ve neon şeritlerin ışığı bir kez hesaplanır (`LIVE_LAMPS` = canlı kalan 5 spot) |
| `src/autores.ts` | Bilgisayar yetişemezse çözünürlüğü kademeli düşürür (oda ve hücre) |
| `src/ui-state.ts` | `UI.overlay`: kütüphane açıkken oda tuşları dinlenmez, oda çizilmez |
| `cdp.mjs`, `adimlar.mjs`, `robot-adimlar.mjs`, `ai-adimlar.mjs`, `lib-adimlar.mjs` | Başsız Edge ile ekran görüntüsü (`npm run shot`, `npm run shot:robot`, `npm run shot:ai`, `npm run shot:lib`, çıktı `.shots/`) |
| `public/models/` | `staubli-tx2-60` (Apache-2.0, README'de kaynak), `ur5e-gripper` (BSD-3) |

## Kendini kontrol etme

Her görsel değişiklikten sonra dev sunucusu açıkken `npm run shot` (oda) ve `npm run shot:robot` (sergi) çalıştır,
`.shots/*.png` dosyalarını aç ve bak. Başka adres için: `node cdp.mjs .shots adimlar.mjs http://localhost:5175/`.
Edge'in profil klasörü mutlak yol olmalı; göreli yolda Edge debug portunu açmıyor.
`cdp.mjs` adrese `?serbest` ekler: ana menü atlanır, doğrudan serbest dolaşma açılır.
Sergi yüklenince `#app` üstünde `data-loaded="1"` olur. `window.inspect` ile adım adım sürülür:
`enter(0|1)`, `part('dirsek')` (ikinci çağrı ayırır), `comp('motor')`, `cab(null)`, `all()`, `move(eklem, derece)`, `kick(eklem)`, `run()`,
`view([x,y,z],[hedef])`, `walk(x, z, yawDerece)`, `skip()` (kamera uçuşunu bitirir). Alt çubukta "Hepsini birleştir" bir şey ayrıkken açılır. Yürüme tuşları CDP `Input.dispatchKeyEvent` (`code: 'KeyW'`) ile denenir.
Gerçek fare olaylarıyla tıklama da çalışıyor (`mouse('mousePressed', x, y)`).
İstasyon: `inspect.walk(-2.45, 0.8, 90)` önüne getirir, sonra E tuşu ya da `ai.zoom()`; `ai.state()` tur, adım ve bulunan parçayı verir, `window.station` istasyonun kendisi.
Kütüphane: `inspect.walk(1.8, -0.55, -70)` önüne getirir, E ya da `lib.open()` ilk sayfayı açar; `lib.choose('field'|'library')`, `lib.home()`; `lib.proc()` doğrudan sayfaya geçer: `lib.proc('sorting'|'assembly'|'testing')`, `lib.flow([...])`, `lib.run()`, `lib.act('nudge')`, `lib.state()` (döngü, beceri, tespitler, doğrulama). `LIB_PROC=assembly node cdp.mjs .shots lib-adimlar.mjs` yalnız birini dener.
Yeni prosesler: `lib.proc('quality'|'learning'|'tending')`, `lib.preset(n)` müşteri akışını seçer, `lib.ff(saniye)` hücreyi hızlı ileri sarar (test için). Learning akış 1, önce akış 0'ın beceriyi kaydetmesini ister.
Saha: `lib.proc('field')`, `lib.field().select('plc')`, `lib.act('grip'|'wire'|'slip')`, `lib.field().stepMode`, `.next()`.
Machine Tending tepsi boşalınca 10 s parça bekler, gelmezse güvenli konumda durur. Aynı anda en çok 2 başsız tarayıcı aç, fazlası belleği bitiriyor.

## Bilerek böyle, geri alma

| Ne | Neden |
|---|---|
| EffectComposer çizim hedefi `samples: 4` | Olmazsa ince neon şeritler kesik kesik ve titrek görünüyor |
| Çerçeveli panoda şeritler çerçeveden 2 mm içeride, ExtrudeGeometry pahsız | Pah ya da çakışan yüzler noktalı çizgi yapıyordu |
| Lamba diski `y=-0.26`, yarıçap 0.15 | Abajurun iç yüzüne değince kenarda noktalı halka çıkıyordu |
| Lamba sıraları `z = -3.7, -1.1, 2.0, 4.0` | Lamba panonun hemen önünde olunca spot panoda yumurta biçimli leke yapıyordu |
| Sis yok | Küçük odada sis her şeyi yutuyordu |
| Yarım küre ışığının alt rengi açık petrol mavisi | Tavan aşağı bakıyor; bu olmadan kafes tavan simsiyah |
| RoboDK `.robot` dosyası kullanılmıyor, ROS-Industrial TX2-60 STL'leri kullanılıyor | `.robot` kapalı biçim, yeniden dağıtma izni yok; ROS modeli Apache-2.0 |
| Kaidenin üstünde dolu metal plaka yok, yalnız ince çelik çerçeve | Dolu metal yüzey ortam haritasını yansıtıp kaideyi bembeyaz gösteriyordu |
| Kaide robot yüklenince çalışma yönüne (`workPhi`) döner, merkezi robottan 12 cm öne kayık | Kaplar ve parça önde duruyor; robotun arkasında boş kaide alanı olmasın |
| Oda yerleşimi `K` çarpanıyla ölçeklenir (lambalar, panolar, sergiler, kamera noktaları) | Eşyaların boyu değil aralarındaki boşluk büyüsün; lamba-pano ilişkisi bozulmasın |
| Modül dışarı çıkma mesafesi (`out`) eklemin yarı kalınlığı + modülün açılmış yarı boyu kadar | Kısa olunca enkoder ve fren kolun içinde kalıyordu |
| Stäubli dirsek parçası yukarı (`z`) ayrılır, modül yana (`−y`) çıkar | Aynı yöne gidince ayrılan ön kol modülün önünü kapatıyordu |
| Etiketler `sizeAttenuation: false` | Küçük bilek modüllerinde etiketler okunmayacak kadar küçülüyordu |
| Cobotun iş noktası (`tcp`) parmak ağının gerçek ucundan 5 mm içeride, düğüm yerinden değil | Düğümler uçtan ~6 cm yukarıda; parmaklar bütün sahnelerde masanın ve soketin 2–5.6 cm içine giriyordu |
| "İçini göster" robot dururken de çalışır; girişte kapalı, çalıştırınca açılır, bitince kapanır | Eskiden yalnız çalışırken etkisi vardı, düğme bozuk sanılıyordu |
| Cobota yandan bakılarak girilir (`exhibitView`) | Önden kol kameraya doğru katlı kaldığı için kısa görünüyordu; modelin boyu değişmedi |
| İstasyon paneli yalnız yakınlaşınca açık, Q ile kapanır; önünde yalnız ipucu ve duvar tabelası | Panel, önünde durdukça hiç kapanmıyordu |
| Operatörün eli (`src/lib/hand.ts`) takıma bağlı değil, her karede bileğin yerine konur; eldiven gri | Bilek dönünce kol da savrulmasın; ten rengi soketin turuncu aralığına giriyordu |
| Hareket eklemi yalnız hareket ederken (ve 2 s sonrasına kadar) röntgenli | Sürekli röntgen, girişte kolu yarı saydam ve tuhaf gösteriyordu |
| Kart halkası ve gövde kesiği aynı dilimde açık | Dolu kart, eksene bakınca modülün içini kapatıyordu |
| "Dış kuvvet" 1.6 s süren sabit itme, darbe değil | Darbe kolu 250° savuruyordu; sabit itmede integral düzeltmesi görünüyor |
| Kök dönüşleri Stäubli `-0.04`, cobot `-1.88` | Ev duruşunda takımın (çalışma alanının) yönü tam +z, yani odaya ve girişe baksın diye ölçülerek bulundu |
| Kabinler robotların arkasında ve dışında (robottan 0.75 m geride, 1.6 m dışarıda) | Robotun yanında durunca ayrılan eklem modülü (yana çıkar) kabinin içine giriyordu |
| İş duruşları ters kinematikle yüklemede hesaplanır, elle açı yazılmaz | Kaplar ve parça kaideye konur, hedefler onlardan çıkar; ölçek ya da yer değişince kendiliğinden uyar |
| Program adımında bütün eklemler aynı sürede varır (`command(q, T)`) | Ayrı ayrı varınca uç eğri çizip kaba çarpıyormuş gibi görünüyordu |
| Çalışırken `servo = true`: adım aralarında fren kapanmaz | Gerçekte de program boyunca servo açık kalır; fren yalnız sonda kapanır |
| Yürürken kamera konumu doğrudan yazılır (lerp yok) | Yumuşatma, hızı 60 karede ~5 kat düşürüyordu; yürüme çok yavaştı |
| Q (ya da yürüme tuşu) robottan olduğun yerde çıkar; Esc genel görünüme uçar | Kullanıcı incelemeden çıkıp gezmeye devam edemiyordu |
| Yürürken `controls.update()` çağrılmaz | OrbitControls kamerayı hedefe çevirip birinci şahıs bakışı bozuyordu |
| İstasyon parçanın yerini/biçimini sahneden okumaz; kamera gerçekten çizilir, robot hedefi pikselden çıkarır | Gösterilen şey algılamadan harekete giden yol; parça alınırken de "en yakın parça parmakların arasında mı" diye fiziksel denetim yapılır |
| Kamera görüntüsünde pozlama kazancı yok, halka ışık 0.6 | Daha parlakta üst yüzler beyaza kaçıp renk eşiğinin altında kalıyordu (altıgen görülmedi, küp yanlış ölçüldü) |
| Biçim yalnız üst yüzden (bloğun en parlak %70'i) çıkarılır | Yan yüzler perspektifle silueti bozuyor, küp ve altıgen karışıyordu |
| Parmak açıklığı modelden ölçülerek kalibre edilir (`Arm.calibrate`) | Açı → açıklık ilişkisi doğrusal değil; parça genişliğine göre tutucuyu doğru açmak için |
| Kütüphane hücresi ayrı çizici ve sahne; açıkken oda çizilmez | Oda sahnesinde ışık ve sis ayarı hücreyi bozuyordu; iki sahneyi birden çizmek yavaştı |
| Hücrede kamera görüntüsü renk aralığıyla bölütlenir (`segment(minPx, hue)`) | Mavi gövde ile içindeki pirinç pim tek bölge oluyordu |
| Modülün merkezi yönlü kutunun uçlarından, yönü iki yarının piksel farkından | Beyaz konnektör bölütlenmediği için ağırlık merkezi 2 mm kayıyordu; aynı boşluk konnektör ucunu gösteriyor |
| Kasada parçalar duvardan en az 3.5 cm içeride doğar | Duvara yakın parçalar perspektifle kesiliyor ve parmaklar duvara çarpıyordu |
| Takmada fizik gerçek delik eksenine bakar, robot yalnız kuvveti görür | Spiral arama, çekimden sonra kayan gövdeyi kuvvetle bulsun diye |
| Tutucu kuvvet sınırıyla kapanır, parçanın gerçek genişliğinde durur | Görüntüden ölçülen genişlik yan yüzlerle 1–4 mm fazla çıkıyordu |
| Tezgâh içi ışığı çok zayıf (0.035) | Daha parlakta tezgâhın içi beyaza kaçıyordu |
| Kayıtlı beceride konnektör `full` açıyla kavranır | 180° ters tutulunca kablo bilek kamerasını kapatıyordu |
| Soketin üstüne gelip ikinci kez bakılır | İlk bakış eğik; konum hatalı çıkıyordu |
| Odadaki kütüphane ekranında ayrı beceri listesi yok | Altı kartın her biri kendi becerilerini gösteriyor |
| Odada yalnız 5 canlı spot var, neon ve öteki lambalar `bake.ts` haritasında; RectAreaLight hiçbir yerde yok | 12 spot + 8 alan ışığı açılışı 16 s, kareyi 90–250 ms yapıyordu (ölçüldü 2026-12-24) |
| Sahnedeki ışık sayısı hiç değişmez (robotlar yüklenince ya da proses değişince ışık eklenmez, `visible` ile kapatılmaz; şiddeti 0 yapılır) | Sayı değişince bütün gölgelendiriciler yeniden derleniyor, ekran donuyor |
| Gölgelendiriciler `compileAsync` ile, çizim hedefi composer'ınki iken derlenir; önce oda görünür, robotlar sonra eklenir | Yoksa ilk karede hepsi birden derlenip sayfayı kilitliyor |
| Kare sınırı: en çok ~60, boşta (3 s dokunulmaz ve hiçbir şey hareket etmezse) 12 (`main.ts` `frame`) | 144 Hz ekranda sahne durmadan çiziliyor, ekran kartı %100 çalışıp bilgisayarı ısıtıyordu |
| Çizicilerde `antialias: false` | Kenar yumuşatma zaten composer hedefinde (`samples: 4`); ikincisi boşa çalışıyordu |
| Kütüphane hücresi oda açılır açılmaz hazırlanır | Kurulum ~1.8 s sürüyor; yürürken ya da E'ye basınca takılıyordu |
| Test yakınlaşmasında kamera kafesin içinde ve sağda (`view("test")`); görüşün önüne giren direk saydamlaşır (`fadePosts`) | Kamera ön sağ direğin arkasında kalıyordu; tam karşıdan bakınca da tutucu cihaz ekranını kapatıyordu |
| Saha sekmesinde beceri listesi, iş akışı ve müdahale paneli gizli (`#lib.field`), kamera görüntüsü yalnız kamera seçiliyken ya da çekim adımında | Kablolar ve pano o panellerin altında kalıyordu |
| Elektrikli tutucu dönüştürücüden (RS-485), pnömatik tutucu I/O kutusu ve vanadan geçer | İki tutucunun bağlantı farkı görülsün; dönüştürücünün bir işi olsun |
| `ui.ts` içinde `$()` ilk eşleşeni bulur: kütüphane düğmeleri `.run:not(.eqrun)`, `.detail:not(.eqd)` ile seçilir | Saha sayfası aynı sınıfları kullanıyor; bir kez kütüphanenin Çalıştır düğmesi bu yüzden çalışmadı. Düğmeleri `lib.run()` ile değil gerçek tıklamayla dene |
| Saha işaretlerinde `unline("")` / `clearMarks()` kullanılmaz | Katmandaki adsız nesneleri (tıklama kutuları, noktalar) de siler |
| İlk sayfa açıkken hücre çizilmez; çalışan akış varsa 8 kat hızlı durdurulur | Geri dönüp öteki sayfaya geçince beklenmesin |
| Hücredeki masa görüntüsü birleştirilmiş tek model (`still`), malzemeleri hafif `emissive` | Yüzlerce ayrı parça odayı yavaşlatır; köşe loş, ışık eklenemez |
| Hücrenin profili ve zemini hafif kendinden ışıklı (`emissive`) | Köşe loş; yeni ışık eklemek gölgelendiricileri ve kare hızını bozar |
| Turdaki bütün beklemeler kare döngüsünde (`Game.until/sleep`), `setTimeout` yok | `P` turu da tam olarak dondurabilsin |
| Menüye dönünce / durak atlanınca yarım kalan program `drain` ile çizilmeden bitirilir | Yoksa sonraki tur ya da serbest dolaşma yarım kalmış robotla başlıyordu |
| Turda üstte görünmez bir katman tıklamaları, `Game` de tuşları yakalar | İzlerken yanlışlıkla akışı bozmasın |
| Menü canlandırması 60 s dokunulmayınca durur | Açık unutulan sayfa bilgisayarı ısıtmasın |

## Temsili olanlar

Eklem modüllerinin iç düzeni, redüktör türü (Stäubli'de sikloidal gösteriliyor; Stäubli kendi JCS redüktörünü kullanır),
kabinlerin içi ve servo kazançları temsilidir. İstasyonda algoritmalar gerçekten çalışır ama basit tutulmuştur (renk eşikleme, kural tabanlı biçim kararı,
sabit masa düzlemi); gerçek bir hücrede 3B kamera, öğrenilmiş algılama ve çarpışma denetimli planlayıcı beklenir. Modül türü rozetleri ürün fikrini gösterir. Katalog değerleri (erişim, yük, tekrarlanabilirlik) `content.ts`'te.

Kütüphane hücresinde kuvvet–tork sensörü, test cihazı ölçümü ve fikstür pahı benzetimdir (değerler temsili); delik ve pim yeri ise
kamera görüntüsünden bulunur. Kural tabanlı tanıma "tanıtılan ürünle eşleşme" olarak gösterilir; gerçekte öğrenilmiş model olur.

Üç yeni kütüphanede gerçekten hesaplananlar: kamera görüntüsünden bulma, çap/delik ölçümü, OCR (şablon eşleme), yüzey denetimi (basit yama belleği),
gösterimlerden küçük bir model eğitimi, görsel düzeltme, ters kinematik. Benzetim: kuvvet, PLC sinyalleri, CNC, Diffusion Policy, RRT-Connect. Ekranda rozetle ayrılır.
Cognex, Micropsi ve ABB yalnız ticari örnek; algoritmalar onların yöntemi diye sunulmaz.

## Kullanıcı kararları

- 2026-12-24: Mekan olarak iki referans fotoğraftaki neon oda seçildi. Teknoloji ROM-game ile aynı olacak.
- 2026-12-24: Konu robotun içi. Bir fanusta Stäubli TX2-60 endüstriyel robot, yanındaki fanusta cobot. İnceleme robot kolunu,
  kontrol kabinini ve uç ekipmanlarını kapsar. Cobot olarak ROM-game'deki kol (UR5e + Robotiq 2F-85) kullanılır.
  Model olarak kullanıcının Downloads'a koyduğu TX2-60 istendi; RoboDK dosyası yerine aynı robotun açık lisanslı ROS modeli kullanıldı.
- 2026-12-24: Kullanıcı her şeye izin verdi, onay sormadan ilerle.
- 2026-12-24: Cam fanus kaldırıldı, robotlar açık kaidede. Işıklar azaltıldı, özellikle ortadaki panoların şeritleri (`PANEL_NEON_GAIN`, bloom eşiğinin altında). Oda şeritleri `NEON_GAIN` 3'ten 2.2'ye, duvar ışıkları 4/3'ten 2.5/2'ye indi.
- 2026-12-24: Gereksiz yazılar kaldırıldı (başlık kartı, açıklama paragrafları, genel görünüm kartı). Odada birinci şahıs yürüme (WASD, sürükleyerek bakma).
  "Çalıştır": güç → frenler açılır → cobot al-bırak, Stäubli dozlama → hazır konum → frenler kapanır; çalışırken içi ve eklemler görünür.
- 2026-12-24: Robotların altındaki yuvarlak büyük kaide (çap 1.9 m) yerine küçük dikdörtgen kaide (0.9 × 0.9 m). Oda %15 büyütüldü (`K = 1.15`, 9.2 × 11.5 × 3.9 m).
- 2026-12-24: Ortadaki dört panodan üçü kaldırıldı (düz ön pano ve iki yan pano); arkadaki çerçeveli pano kaldı. Robotlar yan yana, odaya (girişe) bakıyor. Yürüme hızı 1.7'den 3.2 m/s'ye çıktı.
- 2026-12-24: Robotlar odanın ortasından arka duvarın önüne alındı (`z -4.2`); kalan çerçeveli pano duvara dayandı, robotların arka fonu.
- 2026-12-24: Fiziksel yapay zekâ bölümü: önce iki istasyon (tanıtılan ürünlerle toplama ve konveyörden ayıklama) düşünüldü, kullanıcı sadeleştirdi: tek masa, küçük kol, ürün tanıtma ve konveyör yok. Parça masada rastgele yer, 4 biçim ve farklı boyutlarda belirir; robot tutucusunu biçime göre ayarlayıp alır, kenara koyar. Önünde E çıkar, E ile yakınlaşılır.
- 2026-12-24: Yazılım kütüphanesi bölümü: odada ekran, E ile tam ekran; solda gerçekçi hücre modeli, yanda kütüphane. İlk üç proses
  Intelligent Sorting, Adaptive Assembly, Intelligent Testing; ortak beceriler Recognize, Locate, Pick, Align, Insert, Place, Test, Sort.
  Müşteri becerileri seçip sıralar; hangi modülün ortak, hangisinin müşteri verisi / eğitim / entegrasyon gerektirdiği gösterilir.
- 2026-12-24: Kütüphaneye Quality Inspection, Skill Learning ve Machine Tending eklendi. Oda ve arayüz yeniden tasarlanmadı; ortak beceriler ile müşteriye özel akış ayrımı ana fikir.
- 2026-12-24: Kütüphanedeki yeniden kullanım tablosu kaldırıldı. Açılış ve kasma şikâyeti: görünüm korunarak ışık hesabı hafifletildi, zeminin kabartma haritası kaldırıldı (zemin çok detaylı olmak zorunda değil).
- 2026-12-24: Kütüphanede yalnız seçili prosesin becerileri listelenir, ötekiler soluk değil gizli.
- 2026-12-24: Kenar panelleri sade: algoritmalar, müşteriden gerekenler, modüller ve ticari bilgi kapalı başlıklar altında; beceri kartlarında harf rozeti yok. Tıklama ipuçları görünür (bir kez: seç, bir daha: içini gör).
- 2026-12-24: Saha ekipmanları tanıtımı istendi (yer serbest bırakıldı): kütüphaneye yedinci sekme olarak eklendi. Üretici adları yalnız örnek; sinyaller yavaşlatılmış benzetim, kamera gerçek görüntüden bulur.
- 2026-12-24: Ekranın ilk sayfası iki büyük seçenek oldu, sayfalara Geri düğmesi geldi; içerikleri değişmedi. Ekran, odaya eklenen büyük boş otomasyon hücresinin önüne alındı (yapılanlar orada oluyormuş havası). Alttaki Stäubli / UR5e düğmeleri kaldırıldı, robotlara tıklanarak girilir. Başlangıç noktası girişe çekildi ki hücre görünsün.
- 2026-12-24: Hücre daraltıldı (3.8 → 2.0 m), içine saha ekipmanları masası yalnız görüntü olarak kondu, ekran küçültüldü. Sonra camlı kabin (iskelet, paneller, tabela) kaldırıldı, ekran masaya yaklaştırıldı. İlk sayfada ve odadaki ekranda başlık yok, yalnız iki seçenek (denenen iki başlık da istenmedi).
- 2026-12-24: Ana menü (Serbest dolaş, Hızlı tur), `P` ile durdurma ve ana menüye dönüş, kendiliğinden ilerleyen tur eklendi. Turun sırasını kullanıcı verdi.
