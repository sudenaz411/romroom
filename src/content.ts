import { EXT_ORDER, EXT_PROCS, EXT_SKILLS, type ExtProc, type ExtSkill, type ProcInfo, type SkillInfo } from "./content-lib";
import { FIELD_PROC } from "./content-field";

// Ekrandaki bütün metinler (Türkçe). Sayılar üreticilerin yayımladığı katalog değerleri; "temsili" yazanlar modelde
// göstermek için seçilmiş tipik değerler, gerçek robottakiyle aynı olmayabilir.
export type Info = { name: string; text: string; how?: string; tech?: [string, string][] };

export const ROBOTS = {
  staubli: {
    name: "Stäubli TX2-60",
    kind: "Endüstriyel robot",
    text: "Altı eksenli, hızlı ve hassas endüstriyel robot kol. Çevresinde güvenlik çiti ya da ışık perdesiyle çalışır. Eksen sürücüleri kolda değil, CS9 kontrol kabininde durur; kola yalnız motor gücü ve enkoder kabloları gider.",
    tech: [["Erişim", "670 mm"], ["Taşıma", "3.5 kg (en çok 4.5 kg)"], ["Tekrarlanabilirlik", "±0.02 mm"], ["Eksen", "6"], ["Kabin", "CS9"]] as [string, string][],
  },
  cobot: {
    name: "UR5e + Robotiq 2F-85",
    kind: "İşbirlikçi robot (cobot)",
    text: "İnsanla aynı alanda, çitsiz çalışabilen hafif robot kol. Çarpışmayı eklemlerdeki akım ve tork ölçümünden anlar ve durur. Her eklem kendi motorunu, sürücüsünü, frenini ve enkoderini taşıyan kapalı bir modüldür; kabinden eklemlere 48 V ve veri yolu gider.",
    tech: [["Erişim", "850 mm"], ["Taşıma", "5 kg"], ["Tekrarlanabilirlik", "±0.03 mm"], ["Eklem", "6, her biri ±360°"], ["Ağırlık", "20.6 kg"]] as [string, string][],
  },
};

export const STAUBLI_PARTS: Record<string, Info> = {
  taban: { name: "Taban", text: "Robotu zemine ya da kaideye bağlayan döküm gövde. Kabinden gelen güç ve enkoder kabloları buradan girer, kolun içinden bileğe kadar uzanır.", tech: [["Bağlantı", "4 cıvata"], ["Kablo girişi", "Arka yüzde konnektör"]] },
  omuz: { name: "Omuz (eksen 1)", text: "Bütün kolu dikey ekseni çevresinde döndürür. Altında, tabanın içinde eksen 1'in motoru, freni ve redüktörü durur.", tech: [["Dönüş", "±180°"], ["Tahrik", "Servo motor + redüktör"]] },
  kol: { name: "Kol (eksen 2)", text: "Omuzdan dirseğe uzanan ana kol. Eksen 2 kolu öne arkaya yatırır; robotun yükünü en çok bu eksen taşır, o yüzden motoru ve redüktörü en büyükleri arasındadır.", tech: [["Dönüş", "±127.5°"], ["Uzunluk", "290 mm (eksen 2–3 arası)"]] },
  dirsek: { name: "Dirsek (eksen 3)", text: "Ön kolu büken eklem. İçinde motor, fren, redüktör, rulman ve enkoder art arda dizilidir: bu parçayı seçince modül dışarı çıkıp bileşenlerine ayrılır.", tech: [["Dönüş", "±152.5°"], ["Sürücü", "CS9 kabininde"]] },
  onkol: { name: "Ön kol (eksen 4)", text: "Bileği taşıyan ön kol kendi ekseni çevresinde döner (eksen 4). Bilek motorları daha küçüktür: yükü taşımaktan çok aletin açısını ayarlarlar.", tech: [["Dönüş", "±270°"], ["Uzunluk", "310 mm (eksen 3–5 arası)"]] },
  bilek: { name: "Bilek (eksen 5)", text: "Aleti yukarı aşağı eğen bilek. Stäubli bileklerinde kablolar ve hava hatları bileğin içinden geçer, dışarıda sarkmaz.", tech: [["Dönüş", "−121° / +132.5°"]] },
  flans: { name: "Alet flanşı (eksen 6)", text: "Aleti kendi ekseni çevresinde döndürür. Ön yüzündeki standart flanşa (ISO 9409) takım değiştirici ya da doğrudan alet bağlanır.", tech: [["Dönüş", "±270°"], ["Flanş", "ISO 9409-1"]] },
  degistirici: { name: "Takım değiştirici", text: "İki parçalı hızlı bağlantı: robot tarafı flanşa sabit, takım tarafı alete bağlı. Kilit pistonu ikisini saniyeler içinde birleştirir; pimlerden hava ve elektrik sinyali geçer. Böylece robot aletini kendisi değiştirebilir.", tech: [["Kilit", "Pnömatik, emniyetli"], ["Geçişler", "Hava ve elektrik pimleri"]] },
  tutucu: { name: "Pnömatik tutucu", text: "Basınçlı havayla çalışan paralel tutucu. Gövdedeki iki hava girişinden biri parmakları açar, diğeri kapatır. Hızlı ve güçlüdür ama kuvvet yalnız hava basıncıyla ayarlanır.", tech: [["Tahrik", "Çift etkili pnömatik silindir"], ["Hava", "~6 bar (temsili)"]] },
  parmak: { name: "Parmaklar", text: "Tutucunun kızaklarına cıvatayla takılan parmaklar. Tutulacak parçanın biçimine göre işlenir; parça değişince yalnız parmaklar değişir.", tech: [["Hareket", "Paralel, kızaklı"]] },
};

export const COBOT_PARTS: Record<string, Info> = {
  taban: { name: "Taban", text: "Robotu masaya ya da kaideye dört cıvatayla bağlar. Güç ve haberleşme kablosu buradan girer, kolun içinden uca kadar uzanır." },
  omuz: { name: "Omuz (eklem 1)", text: "Kolun tamamını dikey ekseni çevresinde döndürür. Her eklem modülünde fırçasız motor, sürücü kartı, harmonik redüktör, fren ve enkoder bir arada durur." , tech: [["Dönüş", "±360°"]] },
  ustkol: { name: "Üst kol (eklem 2)", text: "425 mm'lik alüminyum boru. Eklem 2 onu kaldırıp indirir; yükü en çok bu eklem taşır.", tech: [["Uzunluk", "425 mm"], ["Dönüş", "±360°"]] },
  onkol: { name: "Ön kol (eklem 3)", text: "Dirsek eklemi ön kolu büker. 392 mm'lik ön kol, üst kolla birlikte robotun 850 mm erişimini belirler.", tech: [["Uzunluk", "392 mm"], ["Dönüş", "±360°"]] },
  bilek1: { name: "Bilek 1 (eklem 4)", text: "Bileği yukarı aşağı eğer. Bilek modülleri daha küçüktür: yükü taşımaktan çok aletin açısını ayarlarlar." },
  bilek2: { name: "Bilek 2 (eklem 5)", text: "Bileği sağa sola çevirir; aletin hangi yöne bakacağını belirler." },
  bilek3: { name: "Bilek 3 ve alet flanşı (eklem 6)", text: "Aleti kendi ekseni çevresinde döndürür. Üstündeki standart flanşa (ISO 9409) alet takılır; flanştaki konnektör alete güç ve sinyal taşır." },
  adaptor: { name: "Adaptör plakası", text: "Robotun flanşı ile tutucu arasında köprü. Farklı firmaların aletleri bu ara parçayla aynı robota takılabilir." },
  gripper: { name: "Elektrikli tutucu gövdesi", text: "İçinde elektrik motoru, dişliler ve sürücü kartı var. Parmakları açıp kapatır; kavrama kuvveti ve hızı yazılımdan ayarlanır.", tech: [["Açıklık", "85 mm"], ["Kuvvet", "20–235 N"]] },
  parmak: { name: "Parmaklar", text: "Eklemli iki parmak. Parçayı ya uçlarıyla sıkıştırır ya da şekline uyarak sarar; böylece farklı biçimdeki parçaları aynı tutucu tutabilir." },
};

// eklem modülü bileşenleri; redüktör robotun türüne göre değişir
export function compInfo(key: string, robot: "staubli" | "cobot"): Info {
  const st = robot === "staubli";
  switch (key) {
    case "motor": return { name: "Servo motor", text: "Fırçasız, kalıcı mıknatıslı servo motor. Ortada mıknatıslı rotor döner; çevresindeki bakır sargılı stator onu manyetik alanla çevirir.", how: "Sürücü sargılara sırayla akım verir, dönen bir manyetik alan oluşur ve rotordaki mıknatıslar onu izler. Akım arttıkça tork artar. Modelde akım arttıkça bakır sargılar kızarıyor.", tech: [["Tür", "AC servo, kalıcı mıknatıslı"], ["Hız", "~3000 dev/dk (temsili)"], ["Besleme", st ? "Kabindeki sürücüden 3 faz" : "Eklemdeki karttan, 48 V DC"]] };
    case "fren": return { name: "Fren", text: "Elektrik kesildiğinde ya da eklem durduğunda kolu olduğu yerde tutan yaylı fren. Sürtünme diski, yayla bastırılan plaka ve plakayı geri çeken elektromıknatıstan oluşur.", how: "Hareket komutu gelince önce elektromıknatısa akım verilir, plaka geri çekilir ve disk serbest kalır; motor ancak ondan sonra döner. Eklem durup konuma oturunca akım kesilir, yaylar freni kapatır. Elektrik giderse de fren kendiliğinden kapanır, kol düşmez.", tech: [["Tür", "Yayla kapanan, elektrikle açılan"], ["Açma", "24 V (temsili)"]] };
    case "reduktor": return st
      ? { name: "Redüktör (sikloidal, temsili)", text: "Motorun hızlı ve zayıf dönüşünü yavaş ve güçlü dönüşe çevirir. Stäubli kendi geliştirdiği JCS redüktörlerini kullanır; modelde benzer işi yapan sikloidal redüktör gösteriliyor.", how: "Motorun döndürdüğü krank, iki eksantrik diski sabit pimli halkanın içinde yuvarlar. Diskte halkadan bir lob eksik olduğu için krank bir tur atınca disk yalnız bir lob kadar ilerler. Diskler çıkış flanşını bu yavaş dönüşle çevirir. Modelde iki disk ters fazda dolanıyor, flanştaki sarı işaret yavaşça dönüyor.", tech: [["Oran", "~1:100 (temsili)"], ["Boşluk", "Çok az"], ["Dayanım", "Darbeye dayanıklı, rijit"]] }
      : { name: "Harmonik redüktör", text: "Eliptik dalga üreteci, esneyen dişli kap (flexspline) ve sabit dişli halkadan oluşan dişli kutusu. Hafif ve boşluksuz olduğu için cobot eklemlerinde kullanılır.", how: "Elips döndükçe flexspline'ı esnetip iki karşı noktadan halkaya bastırır. Flexspline'da halkadan 2 diş eksik vardır; elips bir tur atınca flexspline yalnız 2 diş ilerler. Motor 101 tur atınca çıkış bir tur döner, tork yaklaşık 100 kat artar.", tech: [["Oran", "1:101 (temsili)"], ["Boşluk", "Neredeyse sıfır"]] };
    case "rulman": return { name: "Çapraz makaralı rulman", text: "Çıkış flanşını taşıyan rulman. Makaralar sırayla çapraz (bir sağa, bir sola eğik) dizilir; böylece tek rulman hem eksenel hem radyal yükü hem de devirme momentini taşır.", how: "Kolun ağırlığı ve taşıdığı yük redüktöre değil bu rulmana biner; redüktör yalnız dönüşü aktarır. Modelde makaralar çıkışın yarı hızında dönüyor.", tech: [["Tür", "Çapraz makaralı"], ["Taşıdığı", "Eksenel, radyal ve moment yükü"]] };
    case "enkoder": return { name: "Enkoder", text: "Motor milinin açısını ölçen sensör. Çizgili disk motorla döner; okuyucu kafa çizgileri sayar.", how: "Ölçülen açı kontrol yazılımına gider. Yazılım bunu hedefle karşılaştırır; aradaki fark (hata) motora verilecek akımı belirler. Yük kolu aşağı çekip açı biraz kayarsa enkoder bunu görür, yazılım akımı artırarak kolu geri getirir. Mutlak enkoder robot açıldığı anda konumu bilir.", tech: [["Tür", "Mutlak, çok turlu"], ["Çözünürlük", "Tur başına ~1 milyon adım (20 bit, temsili)"], ["Bağlantı", st ? "Kabine dijital kablo" : "Eklem kartına"]] };
    case "surucu": return { name: "Sürücü kartı", text: "Cobot eklemlerinde sürücü eklemin içindedir. Kabinden gelen hedefi alır, enkoderi okur ve motor sargılarına giden akımı ayarlar.", how: "Kart saniyede binlerce kez çalışan akım, hız ve konum döngülerini yürütür. Kabinle tek bir veri yolu üzerinden konuşur; böylece kola yalnız 48 V ve veri kablosu girer.", tech: [["Besleme", "48 V DC"], ["Döngü", "Saniyede ~8000 kez (temsili)"]] };
  }
  return { name: key, text: "" };
}

export function cabInfo(key: string, robot: "staubli" | "cobot"): Info {
  const st = robot === "staubli";
  switch (key) {
    case "kabin": return st
      ? { name: "CS9 kontrol kabini", text: "Robotun beyni ve güç merkezi. İçinde kontrol bilgisayarı, altı eksen sürücüsü, güç kaynağı, güvenlik kartı ve giriş/çıkış klemensleri var. Kapağı açınca bileşenler öne çıkar.", how: "Bilgisayar programdaki hareketi eksen açılarına çevirir ve sürücülere hedef gönderir. Her sürücü kendi eksenindeki motorun sargılarına güç verir, enkoderden gelen ölçümle akımı ayarlar.", tech: [["Sürücüler", "6 eksen, kabinde"], ["Güvenlik", "Çift kanallı, acil stop"], ["Öğretme paneli", "SP2"]] }
      : { name: "Kontrol kutusu", text: "Cobotun kontrol kutusu. İçinde bilgisayar, 48 V güç kaynağı, güvenlik kartı ve G/Ç klemensleri var. Eksen sürücüleri burada değil, eklemlerin içinde.", how: "Bilgisayar hareketi eklem açılarına çevirir ve veri yolu üzerinden saniyede yüzlerce kez eklemlere hedef gönderir; eklemlerdeki sürücüler motoru kendi yönetir.", tech: [["Güç", "230 V AC giriş, 48 V DC çıkış"], ["Sürücüler", "Eklemlerin içinde"]] };
    case "pc": return { name: "Kontrol bilgisayarı", text: "Robot yazılımını çalıştıran endüstriyel bilgisayar. Programdaki her hareketi eklem açılarına çevirir (ters kinematik), yörüngeyi hesaplar ve konum döngüsünü çalıştırır.", tech: [["Görev", "Yörünge, kinematik, konum kontrolü"]] };
    case "surucu": return { name: "Eksen sürücüleri", text: "Her eksen için bir güç kartı. Kontrol yazılımından gelen akım isteğini motor sargılarına giden üç faz akıma çevirir. Yanıp sönen ışık o eksenin çalıştığını gösterir.", how: "Sürücü motor enkoderini okur, sargılardaki akımı ölçer ve transistörleri saniyede binlerce kez açıp kapatarak (PWM) istenen akımı verir.", tech: [["Sayı", "6 (her eksene bir)"], ["Çıkış", "3 faz, PWM"]] };
    case "guc": return { name: "Güç kaynağı", text: st ? "Şebeke gerilimini sürücülerin kullandığı DC bara gerilimine ve kartların 24 V beslemesine çevirir." : "230 V şebekeyi eklemlerin kullandığı 48 V DC'ye çevirir.", tech: [["Giriş", "230 V AC"]] };
    case "guvenlik": return { name: "Güvenlik kartı", text: "Acil stop, kapı ve ışık perdesi gibi sinyalleri iki ayrı kanaldan izler. Biri bile tetiklenirse motor gücünü keser; frenler kapanır ve kol olduğu yerde kalır.", tech: [["Yapı", "Çift kanallı"]] };
    case "gc": return { name: "G/Ç klemensleri", text: "Konveyör, sensör, PLC ve tutucunun hava valfi gibi çevredeki cihazlarla konuşan dijital ve analog giriş/çıkışlar.", tech: [["Örnek", "Tutucu valfi, parça sensörü"]] };
    case "panel": return { name: "Öğretme paneli", text: "Robotu elle hareket ettirmek, nokta kaydetmek ve program yazmak için kullanılan el terminali. Üstündeki kırmızı acil stop düğmesi güvenlik kartına bağlıdır.", tech: [["Acil stop", "Çift kanallı"]] };
  }
  return { name: key, text: "" };
}

export const LOOP_HELP = "Hedef açıyı seçip Gönder'e bas. Kontrol yazılımı yörüngeyi hesaplar, sürücü freni açar ve motora akım verir. Motor redüktörle yavaşlatılıp kola aktarılır. Enkoder ölçtüğü açıyı geri gönderir; yazılım hedefle ölçüm arasındaki farkı (hata) görüp akımı düzeltir.";

// ---------- Fiziksel yapay zekâ istasyonu: bul ve al ----------
// Modül türü: ortak (her müşteride aynı kod), saha (sahaya özel ayar/entegrasyon), veri (müşteriye özel veri ve eğitim)
export type AiBadge = "ortak" | "saha" | "veri";
export const AI_BADGE: Record<AiBadge, string> = { ortak: "Ortak modül", saha: "Sahaya özel ayar", veri: "Müşteri verisi" };
export const AI_TITLE = "Parçaya uyum sağlayan robot";
export const AI_SUB = "Parça her turda başka bir yerde ve başka bir biçimde gelir. Robot kamerayla bakar, tutuşunu parçaya göre ayarlar.";
export const AI_STEPS: { name: string; algo: string; badges: AiBadge[] }[] = [
  { name: "Görüntü al", algo: "Tepe kamerası, halka ışık, tetiklemeli çekim", badges: ["ortak", "saha"] },
  { name: "Parçayı ayır", algo: "HSV eşikleme + bağlı bileşen etiketleme (ilgi bölgesi: masa)", badges: ["ortak"] },
  { name: "Biçimi tanı", algo: "Kontur analizi: radyal profil, Fourier tanımlayıcıları (4 / 6 köşe), uzama", badges: ["ortak", "veri"] },
  { name: "Konum ve yön", algo: "Görüntü momentleri + köşe fazı; kalibrasyonla piksel → masa (ışın–düzlem kesişimi)", badges: ["ortak", "saha"] },
  { name: "Kavrama seç", algo: "Biçime göre aday kavramalar; parmak açıklığı, köşe, bilek dönüşü puanı", badges: ["ortak", "saha"] },
  { name: "Hareketi planla", algo: "Ters kinematik (sönümlü en küçük kareler) + yaklaşma/çekilme noktaları, eşzamanlı eklem yörüngesi", badges: ["ortak"] },
  { name: "Tutucuyu ayarla, al", algo: "Parmak ön açma, bilek döndürme, yörünge izleme, kavrama", badges: ["ortak"] },
  { name: "Doğrula, bırak", algo: "Parmak açıklığı ölçülür: parça kavrandı mı? Kenardaki kutuya bırakılır", badges: ["ortak"] },
];
export const AI_HINT_NEAR = "Bu robot, parçanın <b>yeri ve şekli değişse de</b> kendini ona uyarlar · <b>E</b> yaklaş ve çalıştır";
export const AI_HINT_ZOOM = "<b>E</b> yeniden çalıştır · <b>Q</b> çık · <b>sürükle</b> döndür · <b>W A S D</b> yürü";

// ---------- Robot beceri kütüphanesi ----------
// Ortak beceriler (her müşteride aynı kod) ve onları sıralayarak kurulan müşteri prosesleri.
// İhtiyaç türü: ortak = olduğu gibi yeniden kullanılır; veri = müşteriden veri; egitim = model eğitimi; entegrasyon = donanım/yazılım bağlantısı
export type LibSkill = "recognize" | "locate" | "pick" | "align" | "insert" | "place" | "test" | "sort" | ExtSkill;
export type LibNeed = "ortak" | "veri" | "egitim" | "entegrasyon";
export type LibProc = "sorting" | "assembly" | "testing" | ExtProc | "field"; // field: beceri akışı yok, saha ekipmanları
export const LIB_NEED: Record<LibNeed, string> = { ortak: "Ortak", veri: "Müşteri verisi", egitim: "Eğitim", entegrasyon: "Entegrasyon" };
export const LIB_SKILL_ORDER: LibSkill[] = ["recognize", "locate", "pick", "align", "insert", "place", "test", "sort", ...EXT_ORDER.quality, ...EXT_ORDER.learning, ...EXT_ORDER.tending];
export const LIB_SKILLS: Record<LibSkill, SkillInfo> = {
  ...EXT_SKILLS,
  recognize: {
    en: "Recognize", tr: "Tanı", what: "Kamera çekim yapar, görüntüdeki nesneleri ayırır ve her birinin hangi ürün olduğunu bulur.",
    algo: "HSV bölütleme → bağlı bileşen → kontur öznitelikleri (radyal profil, Fourier) → tanıtılan ürünlerle en yakın eşleşme",
    core: "Bölütleme, öznitelik çıkarma ve eşleştirme kodu her müşteride aynı.",
    needs: { veri: "Ürün fotoğrafları (ürünü tanıtma)", egitim: "Ürün ailesi büyürse tanıma modeli eğitilir" },
  },
  locate: {
    en: "Locate", tr: "Konumla", what: "Nesnenin masadaki konumunu ve yönünü, gerekiyorsa üstündeki deliklerin ya da konnektörün yerini hesaplar.",
    algo: "Görüntü momentleri, yönlü sınır kutusu, ışın–düzlem kesişimi (kamera kalibrasyonu), CAD ofsetleri",
    core: "Poz hesabı ortak; kamera kalibrasyonu sahada bir kez yapılır.",
    needs: { veri: "CAD: delik ve referans noktaları", entegrasyon: "Kamera montajı ve el–göz kalibrasyonu" },
  },
  pick: {
    en: "Pick", tr: "Al", what: "Aday kavramaları üretir, komşu parçaya ya da duvara çarpanları eler, yolu planlar, alır ve kavramayı doğrular.",
    algo: "Biçime göre aday kavrama, boşluk denetimi, ters kinematik (DLS), eşzamanlı eklem yörüngesi, parmak açıklığıyla doğrulama",
    core: "Kavrama planlama ve hareket planlama ortak.",
    needs: { entegrasyon: "Tutucu türü (paralel, vakum) ve parmak ucu" },
  },
  align: {
    en: "Align", tr: "Hizala", what: "Tutulan parçayı hedefin (delik, fikstür) üstüne getirir ve bilekle yönünü hedefe çevirir.",
    algo: "Hedef pozu (CAD ya da öğretilmiş fikstür) + bilek dönüşü (parça açısı → hedef açısı)",
    core: "Hizalama hesabı ortak.",
    needs: { veri: "Hedef konumu ve tolerans (CAD ya da öğretme)" },
  },
  insert: {
    en: "Insert", tr: "Tak", what: "Pimi deliğe kuvvet kontrollü iter. Yüzeye değerse deliği spiral aramayla bulur.",
    algo: "Uyumlu (empedans) iniş, kuvvet eşiğiyle temas algılama, Arşimet spiral arama, derinlik doğrulama",
    core: "Kuvvet kontrollü takma ve arama ortak.",
    needs: { entegrasyon: "Kuvvet–tork sensörü", veri: "Geçme toleransı ve kuvvet sınırı" },
  },
  place: {
    en: "Place", tr: "Yerleştir", what: "Parçayı hedefe indirir ve tutucuyu açar.",
    algo: "Yaklaşma → iniş → bırakma; bırakma yüksekliği hedeften",
    core: "Olduğu gibi yeniden kullanılır.",
    needs: {},
  },
  test: {
    en: "Test", tr: "Test et", what: "Ürünü fikstürde sıkar, test cihazına ölçtürür ve sonucu okur.",
    algo: "Kıskaç kapat → cihaza komut (SCPI) → ölçüm → reçete sınırlarıyla karar",
    core: "Test akışı ortak; cihaz sürücüsü müşteriye göre.",
    needs: { entegrasyon: "Test cihazı ve PLC haberleşmesi", veri: "Test reçetesi ve sınır değerleri" },
  },
  sort: {
    en: "Sort", tr: "Ayır", what: "Kurala göre parçanın gideceği kutuyu seçer ve parçayı oraya götürür.",
    algo: "Kural tablosu: ürün sınıfı ya da test sonucu → kutu",
    core: "Kural motoru ortak.",
    needs: { veri: "Ayırma kuralı (hangi ürün hangi kutuya)" },
  },
};
export const LIB_PROCS: Record<LibProc, ProcInfo> = {
  sorting: {
    en: "Intelligent Sorting", short: "Sorting", tr: "Akıllı ayıklama", team: "Lojistik ekibi",
    what: "Ürünler tanıtılır; robot karışık kasadaki ürünleri tanır ve kurala göre kutulara ayırır.",
    flow: ["recognize", "locate", "pick", "sort", "place"],
    needs: {
      veri: ["3 ürünün fotoğrafları ve ölçüleri (A blok, B burç, C somun)", "Kural: A → kutu A, B → kutu B, C → kutu C"],
      egitim: ["Yeni ürün eklenince tanıtma; ürün çok çeşitlenirse tanıma modeli eğitimi"],
      entegrasyon: ["Tepe kamerası ve ışık", "Paralel tutucu"],
    },
    acts: [{ key: "shuffle", label: "Parçaları karıştır" }, { key: "refill", label: "Kasayı yeniden doldur" }],
  },
  assembly: {
    en: "Adaptive Assembly", short: "Assembly", tr: "Uyarlamalı montaj", team: "Montaj ekibi",
    what: "Robot gövdeyi ve pimleri bulur, pimi kavrar, gövdedeki deliğe hizalar ve kuvvet kontrollü takar.",
    flow: ["recognize", "locate", "pick", "align", "insert"],
    needs: {
      veri: ["Gövde CAD'i: delikler merkezden ±40 mm", "Geçme: pim Ø12, delik Ø12.6; kuvvet sınırı 25 N"],
      egitim: ["Gerekmez: yeni gövde tipinde yalnız CAD eklenir"],
      entegrasyon: ["Kuvvet–tork sensörü", "Pim besleyici"],
    },
    acts: [{ key: "move", label: "Gövdeyi taşı" }, { key: "nudge", label: "Çekimden sonra gövdeyi 2.5 mm it" }],
  },
  testing: {
    en: "Intelligent Testing", short: "Testing", tr: "Akıllı test", team: "Test ekibi",
    what: "Robot ürünü tanır, yönünü bulur, test fikstürüne yerleştirir, test eder ve sonuca göre OK ya da NOK kutusuna ayırır.",
    flow: ["recognize", "locate", "pick", "align", "place", "test", "sort"],
    needs: {
      veri: ["Ürün fotoğrafları ve konnektör yönü", "Test reçetesi: akım 20–80 mA, gerilim 4.90–5.10 V", "Fikstür konumu (öğretme)"],
      egitim: ["İstenirse görsel kusur için kalite kontrol modeli"],
      entegrasyon: ["Test cihazı (SCPI)", "PLC: fikstür kıskacı", "Sonuçların MES'e yazılması"],
    },
    acts: [{ key: "shuffle", label: "Ürünleri karıştır" }, { key: "fail", label: "Sonraki ürün testi geçemesin" }],
  },
  ...EXT_PROCS,
  field: FIELD_PROC,
};
export const LIB_ERR = {
  empty: "İş akışı boş: kütüphaneden beceri ekle.",
  locate: "Önce Recognize: neyin konumlanacağı bilinmiyor.",
  pick: "Önce Locate: parçanın yeri bilinmiyor.",
  pickHeld: "Elde zaten parça var.",
  align: "Hizalanacak parça elde değil.",
  alignNo: "Bu hücrede hizalanacak hedef (delik ya da fikstür) yok.",
  insertNo: "Bu hücrede takılacak delik yok.",
  insert: "Önce Align: pim deliğin üstünde değil.",
  place: "Yerleştirmek için elde parça ve hedef (Align ya da Sort) olmalı.",
  testNo: "Bu hücrede test cihazı entegrasyonu yok.",
  test: "Test için ürün fikstürde olmalı (Align → Place).",
  sortNo: "Bu hücrede ayırma kutusu yok.",
  sort: "Ayırmak için ürün sınıfı (Recognize) ya da test sonucu gerekir.",
  sortNone: "Ayrılacak parça elde ya da fikstürde değil.",
  endHeld: "Akış bitince parça elde kalıyor.",
  endFix: "Akış bitince ürün fikstürde kalıyor.",
};
export const LIB_TITLE = "Robot Yazılımı Kütüphanesi";
// ekranın ilk sayfası: iki seçenek
export const HOME = {
  field: { name: "Basic Field Equipment", tr: "Saha ekipmanları", what: "Sensör, kamera, tutucu, PLC, HMI ve ağ cihazları ne işe yarar, birbiriyle nasıl konuşur?" },
  library: { name: LIB_TITLE, tr: "Robot software library", what: "Robotun hazır becerileri ve bunlarla kurulan altı proses: ayıklama, montaj, test, kalite, öğrenme, makine besleme." },
};
// ana menü, durdurma ve hızlı tur
export const MENU = {
  free: "Serbest dolaş", freeSub: "Odada kendin gez, istediğini incele",
  tour: "Hızlı tur", tourSub: "Her şeyi sırayla izle, yaklaşık 4 dakika",
  loading: "Yükleniyor…", paused: "Durduruldu", resume: "Devam et (P)", toMenu: "Ana menüye dön", ended: "Tur bitti", skip: "Atla ▸",
  robots: ["Endüstriyel robot · Stäubli TX2-60", "Cobot · UR5e"],
  adaptive: "Parçaya uyum sağlayan robot", field: "Basic Field Equipment", library: LIB_TITLE,
};
export const LIB_HINT = "<b>E</b> Ekranı aç";
